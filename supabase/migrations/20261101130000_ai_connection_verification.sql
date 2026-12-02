-- Verification is specific to the exact stored credential and model revision.
ALTER TABLE public.ai_connections
 ADD COLUMN verification_revision uuid NOT NULL DEFAULT gen_random_uuid(),
 ADD COLUMN verification_status text NOT NULL DEFAULT 'untested' CHECK(verification_status IN ('untested','verified','failed','unknown')),
 ADD COLUMN verification_checked_at timestamptz,
 ADD COLUMN verification_latency_ms integer CHECK(verification_latency_ms BETWEEN 0 AND 180000),
 ADD COLUMN verification_failure text CHECK(verification_failure IN ('access','billing','rate_limit','model','timeout','empty','unavailable'));
CREATE FUNCTION private.invalidate_ai_connection_verification() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF ROW(NEW.provider,NEW.model,NEW.auth_method,NEW.endpoint,NEW.supports_images) IS DISTINCT FROM ROW(OLD.provider,OLD.model,OLD.auth_method,OLD.endpoint,OLD.supports_images) THEN
  NEW.verification_revision:=gen_random_uuid(); NEW.verification_status:='untested';
  NEW.verification_checked_at:=NULL; NEW.verification_latency_ms:=NULL; NEW.verification_failure:=NULL;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.invalidate_ai_connection_verification() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER invalidate_ai_connection_verification BEFORE UPDATE ON public.ai_connections
FOR EACH ROW EXECUTE FUNCTION private.invalidate_ai_connection_verification();

CREATE OR REPLACE FUNCTION public.save_ai_connection(p_owner uuid,p_config jsonb,p_secret text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE cid uuid; sid uuid; cfg public.ai_connections; n integer;
BEGIN
 IF current_setting('request.jwt.claim.role',true) IS DISTINCT FROM 'service_role' OR p_owner IS NULL THEN RAISE EXCEPTION 'Not authorized'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_owner::text,0));
 cid:=NULLIF(p_config->>'id','')::uuid;
 IF cid IS NOT NULL THEN
  SELECT * INTO cfg FROM public.ai_connections WHERE id=cid AND owner_id=p_owner FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Connection unavailable'; END IF;
  IF cfg.provider IS DISTINCT FROM p_config->>'provider' OR cfg.auth_method IS DISTINCT FROM p_config->>'auth_method' THEN RAISE EXCEPTION 'Create a new connection to change provider'; END IF;
 ELSE
  SELECT count(*) INTO n FROM public.ai_connections WHERE owner_id=p_owner;
  IF n>=24 THEN RAISE EXCEPTION 'Connection limit reached'; END IF;
  cid:=gen_random_uuid();
 END IF;
 IF p_secret IS NOT NULL AND (length(p_secret)<8 OR length(p_secret)>4096) THEN RAISE EXCEPTION 'Invalid credential'; END IF;
 IF p_config->>'auth_method'<>'local' AND p_secret IS NULL AND NOT EXISTS(SELECT 1 FROM private.ai_connection_secrets WHERE connection_id=cid) THEN RAISE EXCEPTION 'Credential required'; END IF;
 INSERT INTO public.ai_connections(id,owner_id,provider,label,model,auth_method,endpoint,supports_images,enabled,priority)
 VALUES(cid,p_owner,p_config->>'provider',btrim(p_config->>'label'),btrim(p_config->>'model'),p_config->>'auth_method',p_config->>'endpoint',COALESCE((p_config->>'supports_images')::boolean,true),COALESCE((p_config->>'enabled')::boolean,true),COALESCE(cfg.priority,(SELECT COALESCE(max(priority),-1)+1 FROM public.ai_connections WHERE owner_id=p_owner)))
 ON CONFLICT(id) DO UPDATE SET label=EXCLUDED.label,model=EXCLUDED.model,endpoint=EXCLUDED.endpoint,supports_images=EXCLUDED.supports_images,enabled=EXCLUDED.enabled,updated_at=now();
 IF p_secret IS NOT NULL THEN
  UPDATE public.ai_connections SET verification_revision=gen_random_uuid(),verification_status='untested',verification_checked_at=NULL,verification_latency_ms=NULL,verification_failure=NULL WHERE id=cid AND owner_id=p_owner;
  SELECT vault_secret_id INTO sid FROM private.ai_connection_secrets WHERE connection_id=cid;
  IF sid IS NULL THEN
   sid:=vault.create_secret(p_secret,'rr-ai-'||cid::text,'Owner AI connection');
   INSERT INTO private.ai_connection_secrets VALUES(cid,sid);
  ELSE PERFORM vault.update_secret(sid,p_secret); END IF;
 END IF;
 RETURN cid;
END $$;


CREATE FUNCTION public.record_ai_connection_check(p_owner uuid,p_connection uuid,p_revision uuid,p_status text,p_latency integer,p_failure text DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF current_setting('request.jwt.claim.role',true) IS DISTINCT FROM 'service_role' OR p_status NOT IN ('verified','failed','unknown') THEN RETURN false; END IF;
 UPDATE public.ai_connections SET verification_status=p_status,verification_checked_at=clock_timestamp(),verification_latency_ms=p_latency,verification_failure=p_failure
 WHERE owner_id=p_owner AND id=p_connection AND verification_revision=p_revision;
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.record_ai_connection_check(uuid,uuid,uuid,text,integer,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.record_ai_connection_check(uuid,uuid,uuid,text,integer,text) TO service_role;
NOTIFY pgrst,'reload schema';
