-- Owner-private AI connection metadata; credentials never enter readable tables.
CREATE TABLE public.ai_connections (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 provider text NOT NULL CHECK(provider IN ('openrouter','openai','anthropic','gemini','xai','mistral','groq','together','deepseek','ollama','local')),
 label text NOT NULL CHECK(length(label) BETWEEN 1 AND 80),
 model text NOT NULL CHECK(length(model) BETWEEN 1 AND 200),
 auth_method text NOT NULL CHECK(auth_method IN ('api_key','oauth','local')),
 endpoint text, supports_images boolean NOT NULL DEFAULT true,
 enabled boolean NOT NULL DEFAULT true, priority integer NOT NULL DEFAULT 0 CHECK(priority BETWEEN 0 AND 1000),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK ((provider IN ('ollama','local') AND auth_method='local' AND endpoint IS NOT NULL) OR (provider NOT IN ('ollama','local') AND auth_method<>'local' AND endpoint IS NULL)),
 CHECK (auth_method<>'oauth' OR provider='openrouter')
);
CREATE INDEX ai_connections_owner_priority ON public.ai_connections(owner_id,priority);
ALTER TABLE public.ai_connections ENABLE ROW LEVEL SECURITY;
CREATE POLICY owner_ai_connections ON public.ai_connections FOR SELECT TO authenticated USING(owner_id=(SELECT auth.uid()));
REVOKE ALL ON public.ai_connections FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.ai_connections TO authenticated;
GRANT ALL ON public.ai_connections TO service_role;
CREATE TABLE private.ai_connection_secrets (
 connection_id uuid PRIMARY KEY REFERENCES public.ai_connections(id) ON DELETE CASCADE,
 vault_secret_id uuid NOT NULL UNIQUE
);
ALTER TABLE private.ai_connection_secrets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.ai_connection_secrets FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.save_ai_connection(p_owner uuid,p_config jsonb,p_secret text DEFAULT NULL)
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
  SELECT vault_secret_id INTO sid FROM private.ai_connection_secrets WHERE connection_id=cid;
  IF sid IS NULL THEN
   sid:=vault.create_secret(p_secret,'rr-ai-'||cid::text,'Owner AI connection');
   INSERT INTO private.ai_connection_secrets VALUES(cid,sid);
  ELSE PERFORM vault.update_secret(sid,p_secret); END IF;
 END IF;
 RETURN cid;
END $$;

CREATE FUNCTION public.get_ai_connection_secret(p_owner uuid,p_connection uuid)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF current_setting('request.jwt.claim.role',true) IS DISTINCT FROM 'service_role' THEN RETURN NULL; END IF;
 RETURN (SELECT v.decrypted_secret FROM public.ai_connections c JOIN private.ai_connection_secrets r ON r.connection_id=c.id JOIN vault.decrypted_secrets v ON v.id=r.vault_secret_id WHERE c.owner_id=p_owner AND c.id=p_connection);
END $$;

CREATE FUNCTION public.remove_ai_connection(p_owner uuid,p_connection uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE sid uuid; legacy_sid uuid;
BEGIN
 IF current_setting('request.jwt.claim.role',true) IS DISTINCT FROM 'service_role' THEN RETURN false; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_owner::text,0));
 IF NOT EXISTS(SELECT 1 FROM public.ai_connections WHERE id=p_connection AND owner_id=p_owner) THEN RETURN false; END IF;
 SELECT vault_secret_id INTO sid FROM private.ai_connection_secrets WHERE connection_id=p_connection;
 SELECT oldref.vault_secret_id INTO legacy_sid FROM private.user_gemini_key_refs oldref JOIN vault.decrypted_secrets oldkey ON oldkey.id=oldref.vault_secret_id JOIN vault.decrypted_secrets newkey ON newkey.id=sid WHERE oldref.user_id=p_owner AND oldkey.decrypted_secret=newkey.decrypted_secret AND EXISTS(SELECT 1 FROM public.ai_connections WHERE id=p_connection AND provider='gemini');
 IF legacy_sid IS NOT NULL THEN
  DELETE FROM private.user_gemini_key_refs WHERE user_id=p_owner;
  DELETE FROM vault.secrets WHERE id=legacy_sid;
 END IF;
 DELETE FROM private.ai_connection_secrets WHERE connection_id=p_connection;
 DELETE FROM vault.secrets WHERE id=sid;
 DELETE FROM public.ai_connections WHERE id=p_connection AND owner_id=p_owner;
 RETURN true;
END $$;

CREATE FUNCTION public.reorder_ai_connections(p_owner uuid,p_ids uuid[])
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF current_setting('request.jwt.claim.role',true) IS DISTINCT FROM 'service_role' OR p_ids IS NULL THEN RETURN false; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_owner::text,0));
 IF cardinality(p_ids)<>(SELECT count(DISTINCT id) FROM unnest(p_ids) id) OR cardinality(p_ids)<>(SELECT count(*) FROM public.ai_connections WHERE owner_id=p_owner) OR EXISTS(SELECT 1 FROM unnest(p_ids) AS requested(id) WHERE NOT EXISTS(SELECT 1 FROM public.ai_connections c WHERE c.id=requested.id AND c.owner_id=p_owner)) THEN RETURN false; END IF;
 UPDATE public.ai_connections c SET priority=sort.ord-1,updated_at=now() FROM unnest(p_ids) WITH ORDINALITY sort(id,ord) WHERE c.id=sort.id AND c.owner_id=p_owner;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.save_ai_connection(uuid,jsonb,text),public.get_ai_connection_secret(uuid,uuid),public.remove_ai_connection(uuid,uuid),public.reorder_ai_connections(uuid,uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.save_ai_connection(uuid,jsonb,text),public.get_ai_connection_secret(uuid,uuid),public.remove_ai_connection(uuid,uuid),public.reorder_ai_connections(uuid,uuid[]) TO service_role;

-- Preserve each existing Gemini connection; duplicate its secret so either
-- old or new UI can remove its own credential without breaking the other.
DO $$ DECLARE r record; cid uuid; sid uuid;
BEGIN
 FOR r IN SELECT k.user_id,v.decrypted_secret FROM private.user_gemini_key_refs k JOIN vault.decrypted_secrets v ON v.id=k.vault_secret_id LOOP
  INSERT INTO public.ai_connections(owner_id,provider,label,model,auth_method,priority) VALUES(r.user_id,'gemini','Gemini','gemini-3.8-flash','api_key',0) RETURNING id INTO cid;
  sid:=vault.create_secret(r.decrypted_secret,'rr-ai-'||cid::text,'Migrated owner Gemini connection');
  INSERT INTO private.ai_connection_secrets VALUES(cid,sid);
 END LOOP;
END $$;
NOTIFY pgrst,'reload schema';
