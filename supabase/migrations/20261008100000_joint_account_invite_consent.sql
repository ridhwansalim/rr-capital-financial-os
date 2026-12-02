-- A designated co-owner must explicitly accept before account data is visible.
-- Existing direct assignments become pending invitations unless already accepted.
INSERT INTO public.account_members(account_id, profile_id, invited_by, status)
SELECT a.id, a.secondary_owner_id, a.owner_id, 'PENDING'
FROM public.accounts a
WHERE a.secondary_owner_id IS NOT NULL
ON CONFLICT (account_id, profile_id) DO NOTHING;

CREATE OR REPLACE FUNCTION private.can_access_account(p_account_id uuid, p_user_id uuid DEFAULT auth.uid())
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp AS $$
  SELECT p_user_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.accounts a WHERE a.id=p_account_id
      AND (a.owner_id=p_user_id OR EXISTS (
        SELECT 1 FROM public.account_members m WHERE m.account_id=a.id
          AND m.profile_id=p_user_id AND m.status='ACCEPTED'
      ))
  )
$$;
REVOKE ALL ON FUNCTION private.can_access_account(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.can_access_account(uuid,uuid) TO authenticated;

-- Keep the invitation table synchronized with the owner's designated co-owner.
CREATE OR REPLACE FUNCTION private.sync_secondary_owner_invitation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.secondary_owner_id IS NOT NULL
     AND OLD.secondary_owner_id IS DISTINCT FROM NEW.secondary_owner_id THEN
    UPDATE public.account_members
       SET status='DECLINED', accepted_at=NULL
     WHERE account_id=OLD.id AND profile_id=OLD.secondary_owner_id
       AND status IN ('PENDING','ACCEPTED');
  END IF;

  IF NEW.secondary_owner_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.secondary_owner_id IS DISTINCT FROM OLD.secondary_owner_id) THEN
    INSERT INTO public.account_members(account_id, profile_id, invited_by, status, accepted_at)
    VALUES (NEW.id, NEW.secondary_owner_id, NEW.owner_id, 'PENDING', NULL)
    ON CONFLICT (account_id, profile_id) DO UPDATE
      SET invited_by=EXCLUDED.invited_by, status='PENDING', accepted_at=NULL;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.sync_secondary_owner_invitation() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS accounts_sync_secondary_owner_invitation ON public.accounts;
CREATE TRIGGER accounts_sync_secondary_owner_invitation
  AFTER INSERT OR UPDATE OF secondary_owner_id ON public.accounts
  FOR EACH ROW EXECUTE FUNCTION private.sync_secondary_owner_invitation();

-- A co-owner can update shared account details only after accepting.
DROP POLICY IF EXISTS accounts_update_owner_or_secondary ON public.accounts;
CREATE POLICY accounts_update_owner_or_accepted_member ON public.accounts FOR UPDATE TO authenticated
  USING (owner_id=(SELECT auth.uid()) OR private.can_access_account(id,(SELECT auth.uid())))
  WITH CHECK ((owner_id=(SELECT auth.uid()) OR private.can_access_account(id,(SELECT auth.uid())))
    AND (secondary_owner_id IS NULL OR secondary_owner_id IS DISTINCT FROM owner_id));

CREATE OR REPLACE FUNCTION public.decline_account_invite(p_account_member_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp AS $$
BEGIN
  UPDATE public.account_members SET status='DECLINED', accepted_at=NULL
   WHERE id=p_account_member_id AND profile_id=auth.uid() AND status='PENDING';
  IF NOT FOUND THEN RAISE EXCEPTION 'Account invitation is not available' USING ERRCODE='42501'; END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.decline_account_invite(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.decline_account_invite(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.list_pending_account_invites()
RETURNS TABLE(id uuid, account_id uuid, account_name text, inviter_name text, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp AS $$
  SELECT m.id, a.id, a.name,
         COALESCE(NULLIF(d.full_name,''), NULLIF(d.username,''), 'RR Capital member'),
         m.created_at
    FROM public.account_members m
    JOIN public.accounts a ON a.id=m.account_id
    LEFT JOIN public.profile_directory d ON d.id=m.invited_by
   WHERE m.profile_id=auth.uid() AND m.status='PENDING'
   ORDER BY m.created_at DESC
$$;
REVOKE ALL ON FUNCTION public.list_pending_account_invites() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.list_pending_account_invites() TO authenticated;

NOTIFY pgrst,'reload schema';
