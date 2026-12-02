-- Transactional integration test against current Supabase auth helpers and real
-- Vault functions. Run after AI migrations. Fixture rows/secrets are rolled back.
BEGIN;
SELECT set_config('request.jwt.claim.role', '', true);
SELECT set_config('request.jwt.claims', '{"role":"service_role"}', true);
DO $test$
DECLARE v_owner uuid; other_owner uuid; cid uuid; rev uuid; cfg jsonb; signature text;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Invalid modern fixture'; END IF;
  SELECT id INTO v_owner FROM auth.users ORDER BY created_at LIMIT 1;
  SELECT id INTO other_owner FROM auth.users WHERE id <> v_owner ORDER BY created_at LIMIT 1;
  IF v_owner IS NULL OR other_owner IS NULL THEN RAISE EXCEPTION 'Two auth fixtures required'; END IF;
  cfg := '{"provider":"openrouter","label":"Modern claims test","model":"openrouter/auto","auth_method":"oauth","enabled":true,"supports_images":false}';
  cid := public.save_ai_connection(v_owner, cfg, 'fixture-only-key-never-used');
  IF public.get_ai_connection_secret(v_owner,cid) IS DISTINCT FROM 'fixture-only-key-never-used' THEN RAISE EXCEPTION 'Modern secret read failed'; END IF;
  IF public.get_ai_connection_secret(other_owner,cid) IS NOT NULL THEN RAISE EXCEPTION 'Foreign secret read'; END IF;
  IF public.remove_ai_connection(other_owner,cid) THEN RAISE EXCEPTION 'Foreign delete'; END IF;
  IF NOT public.reorder_ai_connections(v_owner,ARRAY(SELECT c.id FROM public.ai_connections c WHERE c.owner_id=v_owner ORDER BY c.priority,c.id)) THEN
    RAISE EXCEPTION 'Own reorder failed';
  END IF;
  SELECT verification_revision INTO rev FROM public.ai_connections WHERE id=cid;
  IF public.record_ai_connection_check(other_owner,cid,rev,'verified',50,NULL) THEN RAISE EXCEPTION 'Foreign verification update'; END IF;
  IF NOT public.record_ai_connection_check(v_owner,cid,rev,'verified',50,NULL) THEN RAISE EXCEPTION 'Modern verification record failed'; END IF;
  IF NOT public.consume_financial_advice_quota(v_owner) THEN RAISE EXCEPTION 'Modern advice quota failed'; END IF;
  IF NOT public.consume_receipt_scan_quota(v_owner) THEN RAISE EXCEPTION 'Modern receipt quota failed'; END IF;
  IF NOT public.save_user_gemini_key(v_owner,'fixture-only-gemini-key') THEN RAISE EXCEPTION 'Modern legacy-key save failed'; END IF;
  IF NOT public.has_user_gemini_key(v_owner) THEN RAISE EXCEPTION 'Modern legacy-key status failed'; END IF;
  IF public.get_user_gemini_key(v_owner) IS DISTINCT FROM 'fixture-only-gemini-key' THEN RAISE EXCEPTION 'Modern legacy-key read failed'; END IF;
  IF NOT public.delete_user_gemini_key(v_owner) THEN RAISE EXCEPTION 'Modern key delete failed'; END IF;
  FOREACH signature IN ARRAY ARRAY[
    'public.save_ai_connection(uuid,jsonb,text)', 'public.get_ai_connection_secret(uuid,uuid)',
    'public.remove_ai_connection(uuid,uuid)', 'public.reorder_ai_connections(uuid,uuid[])',
    'public.record_ai_connection_check(uuid,uuid,uuid,text,integer,text)',
    'public.consume_financial_advice_quota(uuid)', 'public.consume_receipt_scan_quota(uuid)',
    'public.save_user_gemini_key(uuid,text)', 'public.get_user_gemini_key(uuid)',
    'public.has_user_gemini_key(uuid)', 'public.delete_user_gemini_key(uuid)'
  ] LOOP
    IF has_function_privilege('authenticated',signature,'EXECUTE') OR has_function_privilege('anon',signature,'EXECUTE')
       OR NOT has_function_privilege('service_role',signature,'EXECUTE') THEN RAISE EXCEPTION 'AI function ACL mismatch: %', signature; END IF;
  END LOOP;
  PERFORM set_config('request.jwt.claims','{"role":"authenticated"}',true);
  IF public.get_ai_connection_secret(v_owner,cid) IS NOT NULL OR public.remove_ai_connection(v_owner,cid) OR public.consume_financial_advice_quota(v_owner) THEN RAISE EXCEPTION 'Authenticated role bypass'; END IF;
  BEGIN
    PERFORM public.save_ai_connection(v_owner,cfg,'fixture-key-not-allowed');
    RAISE EXCEPTION 'Authenticated save allowed';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Not authorized' THEN RAISE; END IF;
  END;
  PERFORM set_config('request.jwt.claims','{}',true);
  IF auth.role() IS NOT NULL OR public.get_ai_connection_secret(v_owner,cid) IS NOT NULL
     OR public.remove_ai_connection(v_owner,cid) OR public.consume_financial_advice_quota(v_owner)
     OR public.record_ai_connection_check(v_owner,cid,rev,'verified',25,NULL)
     THEN RAISE EXCEPTION 'Unclaimed role bypass'; END IF;
  PERFORM set_config('request.jwt.claims','{}',true);
  PERFORM set_config('request.jwt.claim.role','service_role',true);
  IF NOT public.remove_ai_connection(v_owner,cid) THEN RAISE EXCEPTION 'Legacy format compatibility failed'; END IF;
END;
$test$;
ROLLBACK;
