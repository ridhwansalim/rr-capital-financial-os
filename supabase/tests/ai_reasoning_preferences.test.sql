-- Fixture credentials are never sent to a provider; all changes roll back.
BEGIN;
SELECT set_config('request.jwt.claim.role','',true);
SELECT set_config('request.jwt.claims','{"role":"service_role"}',true);
DO $test$
DECLARE owner_id uuid; other_id uuid; cid uuid; rev uuid; next_rev uuid; cfg jsonb;
BEGIN
 SELECT id INTO owner_id FROM auth.users ORDER BY created_at LIMIT 1;
 SELECT id INTO other_id FROM auth.users WHERE id<>owner_id ORDER BY created_at LIMIT 1;
 cfg:='{"provider":"openrouter","label":"Reasoning fixture","model":"fixture/model","auth_method":"api_key","enabled":true,"supports_images":false,"reasoning_effort":"none"}';
 cid:=public.save_ai_connection(owner_id,cfg,'fixture-only-key-never-sent');
 SELECT verification_revision INTO rev FROM public.ai_connections WHERE id=cid;
 IF NOT public.record_ai_connection_check(owner_id,cid,rev,'verified',10,NULL) THEN RAISE EXCEPTION 'Verification fixture failed'; END IF;
 PERFORM public.save_ai_connection(owner_id,(cfg-'reasoning_effort')||jsonb_build_object('id',cid,'label','Renamed'),NULL);
 IF NOT EXISTS(SELECT 1 FROM public.ai_connections WHERE id=cid AND reasoning_effort='none' AND verification_revision=rev AND verification_status='verified') THEN RAISE EXCEPTION 'Legacy omission or rename invalidated unchanged configuration'; END IF;
 PERFORM public.save_ai_connection(owner_id,cfg||jsonb_build_object('id',cid,'reasoning_effort','low'),NULL);
 SELECT verification_revision INTO next_rev FROM public.ai_connections WHERE id=cid;
 IF next_rev=rev OR NOT EXISTS(SELECT 1 FROM public.ai_connections WHERE id=cid AND reasoning_effort='low' AND verification_status='untested' AND verification_checked_at IS NULL) THEN RAISE EXCEPTION 'Reasoning change did not invalidate'; END IF;
 IF public.record_ai_connection_check(owner_id,cid,rev,'verified',10,NULL) THEN RAISE EXCEPTION 'Stale verification accepted'; END IF;
 BEGIN
  PERFORM public.save_ai_connection(other_id,cfg||jsonb_build_object('id',cid),NULL);
  RAISE EXCEPTION 'Foreign update allowed';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Connection unavailable' THEN RAISE; END IF; END;
 BEGIN
  PERFORM public.save_ai_connection(owner_id,cfg||jsonb_build_object('id',cid,'reasoning_effort','invented'),NULL);
  RAISE EXCEPTION 'Invalid effort allowed';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
  PERFORM public.save_ai_connection(owner_id,(cfg-'id')||'{"provider":"gemini"}'::jsonb,'fixture-only-key-never-sent');
  RAISE EXCEPTION 'Unsupported provider effort allowed';
 EXCEPTION WHEN check_violation THEN NULL; END;
 PERFORM set_config('request.jwt.claims','{"role":"authenticated"}',true);
 BEGIN
  PERFORM public.save_ai_connection(owner_id,cfg,NULL);
  RAISE EXCEPTION 'Authenticated client bypass';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Not authorized' THEN RAISE; END IF; END;
 IF has_function_privilege('authenticated','public.save_ai_connection(uuid,jsonb,text)','EXECUTE') OR NOT has_function_privilege('service_role','public.save_ai_connection(uuid,jsonb,text)','EXECUTE') THEN RAISE EXCEPTION 'ACL mismatch'; END IF;
END $test$;
ROLLBACK;
