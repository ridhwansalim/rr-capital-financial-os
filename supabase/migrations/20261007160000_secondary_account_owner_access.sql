-- Direct joint ownership for accounts. Each co-owner's transaction rows remain
-- attributed to the user who recorded them.
ALTER TABLE public.accounts
  ADD COLUMN IF NOT EXISTS secondary_owner_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='accounts_secondary_owner_distinct' AND conrelid='public.accounts'::regclass) THEN
    ALTER TABLE public.accounts ADD CONSTRAINT accounts_secondary_owner_distinct
      CHECK (secondary_owner_id IS NULL OR secondary_owner_id IS DISTINCT FROM owner_id);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS accounts_secondary_owner_id_idx
  ON public.accounts(secondary_owner_id) WHERE secondary_owner_id IS NOT NULL;

-- Permit label lookup only for people already linked through a co-owned
-- account or an accepted legacy account membership.
CREATE OR REPLACE FUNCTION private.profile_labels(p_profile_ids uuid[])
RETURNS TABLE(id uuid, username text, full_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp AS $$
DECLARE v_user_id uuid := auth.uid();
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
  IF p_profile_ids IS NULL OR cardinality(p_profile_ids) > 100 THEN
    RAISE EXCEPTION 'Invalid profile label request' USING ERRCODE='22023';
  END IF;
  RETURN QUERY
  SELECT d.id,d.username,d.full_name FROM public.profile_directory d
  WHERE d.id=ANY(p_profile_ids) AND d.id<>v_user_id AND (
    EXISTS (SELECT 1 FROM public.transactions t WHERE t.owner_id=v_user_id AND t.tagged_profile_id=d.id)
    OR EXISTS (SELECT 1 FROM public.obligations o WHERE (o.owner_id=v_user_id OR o.creditor_profile_id=v_user_id OR o.debtor_profile_id=v_user_id) AND (o.creditor_profile_id=d.id OR o.debtor_profile_id=d.id))
    OR EXISTS (SELECT 1 FROM public.recurring_emis e WHERE (e.owner_id=v_user_id OR e.counterparty_profile_id=v_user_id) AND e.counterparty_profile_id=d.id)
    OR EXISTS (SELECT 1 FROM public.settlements s WHERE (s.initiator_id=v_user_id OR s.counterparty_profile_id=v_user_id) AND (s.initiator_id=d.id OR s.counterparty_profile_id=d.id))
    OR EXISTS (SELECT 1 FROM public.accounts a WHERE (a.owner_id=v_user_id AND a.secondary_owner_id=d.id) OR (a.secondary_owner_id=v_user_id AND a.owner_id=d.id))
    OR EXISTS (SELECT 1 FROM public.account_members m JOIN public.accounts a ON a.id=m.account_id WHERE m.profile_id=d.id AND m.status='ACCEPTED' AND (a.owner_id=v_user_id OR a.secondary_owner_id=v_user_id))
  );
END;
$$;
REVOKE ALL ON FUNCTION private.profile_labels(uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.profile_labels(uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION private.can_access_account(p_account_id uuid, p_user_id uuid DEFAULT auth.uid())
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp AS $$
  SELECT p_user_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.accounts a WHERE a.id=p_account_id
      AND (a.owner_id=p_user_id OR a.secondary_owner_id=p_user_id OR EXISTS (
        SELECT 1 FROM public.account_members m WHERE m.account_id=a.id
          AND m.profile_id=p_user_id AND m.status='ACCEPTED'
      ))
  )
$$;
REVOKE ALL ON FUNCTION private.can_access_account(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.can_access_account(uuid,uuid) TO authenticated;

-- Co-owners may edit shared account details, but only the primary owner may
-- transfer ownership or replace/remove the designated secondary owner.
CREATE OR REPLACE FUNCTION private.guard_secondary_account_owner_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp AS $$
BEGIN
  IF NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
    RAISE EXCEPTION 'The primary account owner cannot be changed here' USING ERRCODE='42501';
  END IF;
  IF NEW.secondary_owner_id IS DISTINCT FROM OLD.secondary_owner_id
     AND auth.uid() IS DISTINCT FROM OLD.owner_id THEN
    RAISE EXCEPTION 'Only the primary account owner can change the co-owner' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.guard_secondary_account_owner_change() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS accounts_guard_secondary_owner_change ON public.accounts;
CREATE TRIGGER accounts_guard_secondary_owner_change
  BEFORE UPDATE OF owner_id, secondary_owner_id ON public.accounts
  FOR EACH ROW EXECUTE FUNCTION private.guard_secondary_account_owner_change();

DROP POLICY IF EXISTS accounts_select_owner_or_member ON public.accounts;
DROP POLICY IF EXISTS accounts_insert_owner ON public.accounts;
DROP POLICY IF EXISTS accounts_update_owner ON public.accounts;
DROP POLICY IF EXISTS accounts_update_owner_or_secondary ON public.accounts;
DROP POLICY IF EXISTS accounts_delete_owner ON public.accounts;
DROP POLICY IF EXISTS "Accounts owner" ON public.accounts;
CREATE POLICY accounts_select_owner_or_member ON public.accounts FOR SELECT TO authenticated
  USING (private.can_access_account(id,(SELECT auth.uid())));
CREATE POLICY accounts_insert_owner ON public.accounts FOR INSERT TO authenticated
  WITH CHECK (owner_id=(SELECT auth.uid()) AND (secondary_owner_id IS NULL OR secondary_owner_id IS DISTINCT FROM owner_id));
CREATE POLICY accounts_update_owner_or_secondary ON public.accounts FOR UPDATE TO authenticated
  USING (owner_id=(SELECT auth.uid()) OR secondary_owner_id=(SELECT auth.uid()))
  WITH CHECK ((owner_id=(SELECT auth.uid()) OR secondary_owner_id=(SELECT auth.uid()))
    AND (secondary_owner_id IS NULL OR secondary_owner_id IS DISTINCT FROM owner_id));
CREATE POLICY accounts_delete_owner ON public.accounts FOR DELETE TO authenticated
  USING (owner_id=(SELECT auth.uid()));

DROP POLICY IF EXISTS transactions_select_owner_or_joint_account ON public.transactions;
DROP POLICY IF EXISTS transactions_insert_self_or_joint_account ON public.transactions;
DROP POLICY IF EXISTS transactions_update_own ON public.transactions;
DROP POLICY IF EXISTS transactions_update_own_or_joint_account ON public.transactions;
DROP POLICY IF EXISTS transactions_delete_own ON public.transactions;
CREATE POLICY transactions_select_owner_or_joint_account ON public.transactions FOR SELECT TO authenticated USING (
  owner_id=(SELECT auth.uid())
  OR private.can_access_account(from_account_id,(SELECT auth.uid()))
  OR private.can_access_account(to_account_id,(SELECT auth.uid()))
);
CREATE POLICY transactions_insert_self_or_joint_account ON public.transactions FOR INSERT TO authenticated WITH CHECK (
  owner_id=(SELECT auth.uid()) AND initiator_profile_id=(SELECT auth.uid())
  AND (from_account_id IS NULL OR private.can_access_account(from_account_id,(SELECT auth.uid())))
  AND (to_account_id IS NULL OR private.can_access_account(to_account_id,(SELECT auth.uid())))
);
CREATE POLICY transactions_update_own_or_joint_account ON public.transactions FOR UPDATE TO authenticated
  USING (owner_id=(SELECT auth.uid()) AND (
    (from_account_id IS NULL OR private.can_access_account(from_account_id,(SELECT auth.uid())))
    AND (to_account_id IS NULL OR private.can_access_account(to_account_id,(SELECT auth.uid())))
  ))
  WITH CHECK (owner_id=(SELECT auth.uid()) AND initiator_profile_id=(SELECT auth.uid())
    AND (from_account_id IS NULL OR private.can_access_account(from_account_id,(SELECT auth.uid())))
    AND (to_account_id IS NULL OR private.can_access_account(to_account_id,(SELECT auth.uid()))));
CREATE POLICY transactions_delete_own ON public.transactions FOR DELETE TO authenticated
  USING (owner_id=(SELECT auth.uid()));

-- The balance view is security-invoker, so account and transaction RLS both
-- apply when a secondary owner reads the shared account balance.
ALTER VIEW public.account_balances SET (security_invoker=true);
GRANT SELECT ON public.account_balances TO authenticated;

-- Preserve the established ledger-safe account edit RPC and add one final
-- argument for direct co-owner assignment in the same database transaction.
CREATE OR REPLACE FUNCTION public.update_account_profile_and_adjustment_with_secondary_owner(
  p_account_id uuid,
  p_name text,
  p_type text,
  p_institution text,
  p_card_network text,
  p_last_four text,
  p_credit_limit numeric,
  p_credit_limit_group_id uuid,
  p_statement_day smallint,
  p_due_day smallint,
  p_notes text,
  p_opening_balance numeric,
  p_opening_date date,
  p_adjustment numeric,
  p_link_credit_account_id uuid,
  p_secondary_owner_id uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_transaction_id uuid;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
  IF p_secondary_owner_id IS NOT NULL AND p_secondary_owner_id=v_actor THEN
    RAISE EXCEPTION 'Choose another registered user as co-owner' USING ERRCODE='22023';
  END IF;
  v_transaction_id := public.update_account_profile_and_adjustment(
    p_account_id,p_name,p_type,p_institution,p_card_network,p_last_four,p_credit_limit,
    p_credit_limit_group_id,p_statement_day,p_due_day,p_notes,p_opening_balance,
    p_opening_date,p_adjustment,p_link_credit_account_id
  );
  UPDATE public.accounts SET secondary_owner_id=p_secondary_owner_id
    WHERE id=p_account_id AND owner_id=v_actor;
  IF NOT FOUND THEN RAISE EXCEPTION 'Account not found or not owned by the current user' USING ERRCODE='42501'; END IF;
  RETURN v_transaction_id;
END;
$$;
REVOKE ALL ON FUNCTION public.update_account_profile_and_adjustment_with_secondary_owner(uuid,text,text,text,text,text,numeric,uuid,smallint,smallint,text,numeric,date,numeric,uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.update_account_profile_and_adjustment_with_secondary_owner(uuid,text,text,text,text,text,numeric,uuid,smallint,smallint,text,numeric,date,numeric,uuid,uuid) TO authenticated;

NOTIFY pgrst,'reload schema';
