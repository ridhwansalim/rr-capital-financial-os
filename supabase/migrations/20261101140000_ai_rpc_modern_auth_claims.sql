-- Current PostgREST supplies request.jwt.claims JSON, not the old individual
-- request.jwt.claim.role setting. Supabase's auth.role() supports both formats.
-- Change only the role accessor in this explicit AI-function allowlist. Preserve
-- function signatures, bodies, owner isolation and existing EXECUTE grants.
DO $migration$
DECLARE
  signature text;
  function_oid regprocedure;
  original_definition text;
  updated_definition text;
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'public.save_ai_connection(uuid,jsonb,text)',
    'public.get_ai_connection_secret(uuid,uuid)',
    'public.remove_ai_connection(uuid,uuid)',
    'public.reorder_ai_connections(uuid,uuid[])',
    'public.record_ai_connection_check(uuid,uuid,uuid,text,integer,text)',
    'public.consume_financial_advice_quota(uuid)',
    'public.consume_receipt_scan_quota(uuid)',
    'public.save_user_gemini_key(uuid,text)',
    'public.get_user_gemini_key(uuid)',
    'public.has_user_gemini_key(uuid)',
    'public.delete_user_gemini_key(uuid)'
  ] LOOP
    function_oid := to_regprocedure(signature);
    IF function_oid IS NULL THEN RAISE EXCEPTION 'Required AI function is missing: %', signature; END IF;
    original_definition := pg_get_functiondef(function_oid);
    updated_definition := regexp_replace(original_definition,
      $pattern$(?:pg_catalog\.)?current_setting\('request\.jwt\.claim\.role',\s*true\)$pattern$,
      'auth.role()', 'g');
    IF updated_definition = original_definition AND position('auth.role()' IN original_definition) = 0 THEN
      RAISE EXCEPTION 'Expected AI role guard is missing: %', signature;
    END IF;
    IF updated_definition <> original_definition THEN EXECUTE updated_definition; END IF;
  END LOOP;
END;
$migration$;
NOTIFY pgrst, 'reload schema';
