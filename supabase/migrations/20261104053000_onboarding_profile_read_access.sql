GRANT SELECT (onboarding_version, onboarding_completed_at)
  ON TABLE public.profiles TO authenticated;

NOTIFY pgrst, 'reload schema';
