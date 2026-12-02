ALTER TABLE private.owner_data_resets ADD COLUMN IF NOT EXISTS preferences_reset_at timestamptz;
CREATE OR REPLACE FUNCTION public.get_profile_reset_state() RETURNS timestamptz
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private,pg_temp AS $$
 SELECT preferences_reset_at FROM private.owner_data_resets WHERE owner_id=private.require_user();
$$;
REVOKE ALL ON FUNCTION public.get_profile_reset_state() FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.get_profile_reset_state() TO authenticated;
NOTIFY pgrst,'reload schema';
