ALTER TABLE public.profiles ADD COLUMN onboarding_version integer NOT NULL DEFAULT 0;
ALTER TABLE public.profiles ADD COLUMN onboarding_completed_at timestamptz;
ALTER TABLE public.profiles ADD COLUMN onboarding_security jsonb;

CREATE UNIQUE INDEX profiles_username_lower_key ON public.profiles(lower(username)) WHERE username IS NOT NULL;

CREATE OR REPLACE FUNCTION public.check_username_available(p_username text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp AS $$
DECLARE v_owner uuid := private.require_user(); v_name text := lower(btrim(p_username));
BEGIN
  IF v_name IS NULL OR v_name !~ '^[a-z0-9_]{3,24}$' THEN RETURN false; END IF;
  RETURN NOT EXISTS(SELECT 1 FROM public.profiles WHERE lower(username)=v_name AND id<>v_owner);
END;
$$;
REVOKE ALL ON FUNCTION public.check_username_available(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_username_available(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.complete_initial_setup(
 p_username text, p_full_name text, p_theme_mode text, p_navbar_layout jsonb, p_autolock_minutes integer
) RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp AS $$
DECLARE
 v_owner uuid := private.require_user();
 v_name text := lower(btrim(p_username));
 v_key text; v_max integer; v_completed timestamptz := clock_timestamp();
 v_allowed text[] := ARRAY['/ledger','/accounts','/calendar','/chittis','/debts','/adviser','/reports','/budgets','/financial-health','/vaults','/contacts','/calculators','/shopping-lists','/offline'];
BEGIN
 IF v_name IS NULL OR v_name !~ '^[a-z0-9_]{3,24}$' THEN RAISE EXCEPTION 'Use 3 to 24 letters, numbers or underscores' USING ERRCODE='22023'; END IF;
 IF p_full_name IS NULL OR length(btrim(p_full_name))>80 THEN RAISE EXCEPTION 'Invalid display name' USING ERRCODE='22023'; END IF;
 IF p_theme_mode IS NULL OR p_theme_mode NOT IN('light','dark') THEN RAISE EXCEPTION 'Choose an appearance' USING ERRCODE='22023'; END IF;
 IF p_autolock_minutes IS NULL OR p_autolock_minutes NOT IN(0,1,3,5,10,15,30) THEN RAISE EXCEPTION 'Choose an autolock preference' USING ERRCODE='22023'; END IF;
 IF p_navbar_layout IS NULL OR jsonb_typeof(p_navbar_layout)<>'object' THEN RAISE EXCEPTION 'Choose navigation shortcuts' USING ERRCODE='22023'; END IF;
 FOREACH v_key IN ARRAY ARRAY['mobileSelectedUrls','desktopSelectedUrls'] LOOP
  v_max := CASE WHEN v_key='mobileSelectedUrls' THEN 3 ELSE 10 END;
  IF jsonb_typeof(p_navbar_layout->v_key) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid navigation layout' USING ERRCODE='22023'; END IF;
  IF jsonb_array_length(p_navbar_layout->v_key)>v_max
    OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_navbar_layout->v_key) item WHERE jsonb_typeof(item)<>'string' OR NOT ((item#>>'{}')=ANY(v_allowed)))
    OR (SELECT count(*)<>count(DISTINCT item) FROM jsonb_array_elements(p_navbar_layout->v_key) item)
  THEN RAISE EXCEPTION 'Invalid navigation shortcuts' USING ERRCODE='22023'; END IF;
 END LOOP;
 PERFORM pg_advisory_xact_lock(hashtextextended('rr-username:'||v_name,0));
 IF EXISTS(SELECT 1 FROM public.profiles WHERE lower(username)=v_name AND id<>v_owner) THEN RAISE EXCEPTION 'Username is already in use' USING ERRCODE='23505'; END IF;
 UPDATE public.profiles SET username=v_name,full_name=nullif(btrim(p_full_name),''),theme_mode=p_theme_mode,
  navbar_layout=jsonb_build_object('mobileSelectedUrls',p_navbar_layout->'mobileSelectedUrls','desktopSelectedUrls',p_navbar_layout->'desktopSelectedUrls','_sync',jsonb_build_object('updatedAt',floor(extract(epoch FROM v_completed)*1000),'writerId','initial-setup')),
  onboarding_version=1,onboarding_completed_at=v_completed,
  onboarding_security=jsonb_build_object('autolock_minutes',p_autolock_minutes),updated_at=v_completed
 WHERE id=v_owner;
 IF NOT FOUND THEN RAISE EXCEPTION 'Profile is unavailable' USING ERRCODE='42501'; END IF;
 RETURN v_completed;
END;
$$;
REVOKE ALL ON FUNCTION public.complete_initial_setup(text,text,text,jsonb,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_initial_setup(text,text,text,jsonb,integer) TO authenticated;
