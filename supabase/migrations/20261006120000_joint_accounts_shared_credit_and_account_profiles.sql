-- Add account metadata, joint membership, and shared credit group fields.
-- This additive migration keeps the existing dated opening balance and ledger rows intact.
ALTER TABLE public.accounts
  ADD COLUMN IF NOT EXISTS institution text,
  ADD COLUMN IF NOT EXISTS card_network text,
  ADD COLUMN IF NOT EXISTS notes text,
  ADD COLUMN IF NOT EXISTS statement_day smallint,
  ADD COLUMN IF NOT EXISTS due_day smallint,
  ADD COLUMN IF NOT EXISTS credit_limit_group_id uuid;

CREATE TABLE public.shared_credit_limit_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  credit_limit numeric NOT NULL CHECK (credit_limit > 0 AND credit_limit <= 9999999999.99 AND credit_limit = round(credit_limit, 2)),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, owner_id)
);
ALTER TABLE public.accounts ADD CONSTRAINT accounts_credit_limit_group_fkey
  FOREIGN KEY (credit_limit_group_id) REFERENCES public.shared_credit_limit_groups(id) ON DELETE SET NULL;
CREATE INDEX accounts_credit_limit_group_idx ON public.accounts(credit_limit_group_id) WHERE credit_limit_group_id IS NOT NULL;
ALTER TABLE public.accounts
  ADD CONSTRAINT accounts_statement_day_valid CHECK (statement_day IS NULL OR statement_day BETWEEN 1 AND 31),
  ADD CONSTRAINT accounts_due_day_valid CHECK (due_day IS NULL OR due_day BETWEEN 1 AND 31);

CREATE TABLE public.account_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  invited_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','ACCEPTED','DECLINED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  accepted_at timestamptz,
  UNIQUE(account_id, profile_id),
  CHECK (profile_id <> invited_by)
);
CREATE INDEX account_members_profile_status_idx ON public.account_members(profile_id,status);
ALTER TABLE public.account_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shared_credit_limit_groups ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.account_members TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.shared_credit_limit_groups TO authenticated;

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

CREATE POLICY account_members_read_related ON public.account_members FOR SELECT TO authenticated USING (
  profile_id=(SELECT auth.uid()) OR EXISTS (SELECT 1 FROM public.accounts a WHERE a.id=account_id AND a.owner_id=(SELECT auth.uid()))
);
CREATE POLICY account_members_owner_manage ON public.account_members FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.accounts a WHERE a.id=account_id AND a.owner_id=(SELECT auth.uid())))
  WITH CHECK (EXISTS (SELECT 1 FROM public.accounts a WHERE a.id=account_id AND a.owner_id=(SELECT auth.uid())));
CREATE POLICY shared_credit_groups_owner_all ON public.shared_credit_limit_groups FOR ALL TO authenticated
  USING (owner_id=(SELECT auth.uid())) WITH CHECK (owner_id=(SELECT auth.uid()));

DROP POLICY "Accounts owner" ON public.accounts;
CREATE POLICY accounts_select_owner_or_member ON public.accounts FOR SELECT TO authenticated
  USING (private.can_access_account(id,(SELECT auth.uid())));
CREATE POLICY accounts_insert_owner ON public.accounts FOR INSERT TO authenticated WITH CHECK (owner_id=(SELECT auth.uid()));
CREATE POLICY accounts_update_owner ON public.accounts FOR UPDATE TO authenticated
  USING (owner_id=(SELECT auth.uid())) WITH CHECK (owner_id=(SELECT auth.uid()));
CREATE POLICY accounts_delete_owner ON public.accounts FOR DELETE TO authenticated USING (owner_id=(SELECT auth.uid()));

DROP POLICY transactions_select_own ON public.transactions;
DROP POLICY transactions_insert_own ON public.transactions;
DROP POLICY transactions_update_own ON public.transactions;
DROP POLICY transactions_delete_own ON public.transactions;
CREATE POLICY transactions_select_owner_or_joint_account ON public.transactions FOR SELECT TO authenticated USING (
  owner_id=(SELECT auth.uid()) OR private.can_access_account(from_account_id,(SELECT auth.uid()))
  OR private.can_access_account(to_account_id,(SELECT auth.uid()))
);
CREATE POLICY transactions_insert_self_or_joint_account ON public.transactions FOR INSERT TO authenticated WITH CHECK (
  owner_id=(SELECT auth.uid()) AND initiator_profile_id=(SELECT auth.uid())
  AND (from_account_id IS NULL OR private.can_access_account(from_account_id,(SELECT auth.uid())))
  AND (to_account_id IS NULL OR private.can_access_account(to_account_id,(SELECT auth.uid())))
);
CREATE POLICY transactions_update_own ON public.transactions FOR UPDATE TO authenticated
  USING (owner_id=(SELECT auth.uid()))
  WITH CHECK (owner_id=(SELECT auth.uid()) AND initiator_profile_id=(SELECT auth.uid()));
CREATE POLICY transactions_delete_own ON public.transactions FOR DELETE TO authenticated USING (owner_id=(SELECT auth.uid()));

CREATE OR REPLACE FUNCTION private.require_account(p_owner uuid,p_account uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private, pg_temp AS $$
BEGIN
 IF p_owner IS NULL OR p_owner IS DISTINCT FROM auth.uid() OR p_account IS NULL
    OR NOT private.can_access_account(p_account,p_owner) THEN
   RAISE EXCEPTION 'Account does not belong to the participant' USING ERRCODE='42501';
 END IF;
END $$;
REVOKE ALL ON FUNCTION private.require_account(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.validate_transaction_accounts()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog,public,private,pg_temp AS $$
BEGIN
  IF NEW.owner_id IS DISTINCT FROM auth.uid() OR NEW.initiator_profile_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Transaction owner must be the signed-in participant' USING ERRCODE='42501';
  END IF;
  IF NEW.from_account_id IS NOT NULL THEN PERFORM private.require_account(NEW.owner_id,NEW.from_account_id); END IF;
  IF NEW.to_account_id IS NOT NULL THEN PERFORM private.require_account(NEW.owner_id,NEW.to_account_id); END IF;
  IF NEW.contact_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.contacts WHERE id=NEW.contact_id AND owner_id=NEW.owner_id) THEN
    RAISE EXCEPTION 'Contact does not belong to the transaction owner' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.validate_transaction_accounts() FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION private.enforce_transaction_opening_date()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog,public,private,pg_temp AS $$
DECLARE v_account record; v_expected integer:=0; v_seen integer:=0; v_date date;
BEGIN
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  IF NEW.created_at IS NULL THEN RAISE EXCEPTION 'Transaction date is required' USING ERRCODE='22023'; END IF;
  v_date := (NEW.created_at AT TIME ZONE 'Asia/Kolkata')::date;
  IF NEW.from_account_id IS NOT NULL THEN PERFORM private.require_account(NEW.owner_id,NEW.from_account_id); v_expected:=v_expected+1; END IF;
  IF NEW.to_account_id IS NOT NULL THEN PERFORM private.require_account(NEW.owner_id,NEW.to_account_id); v_expected:=v_expected+1; END IF;
  FOR v_account IN SELECT a.id,a.opening_date FROM public.accounts a WHERE a.id=ANY(ARRAY[NEW.from_account_id,NEW.to_account_id]::uuid[]) ORDER BY a.id FOR UPDATE LOOP
    v_seen:=v_seen+1;
    IF v_date < v_account.opening_date THEN RAISE EXCEPTION 'Transaction date precedes account opening date (%)',v_account.opening_date USING ERRCODE='22023'; END IF;
  END LOOP;
  IF v_seen<>v_expected THEN RAISE EXCEPTION 'Account access was revoked or is not valid' USING ERRCODE='42501'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.enforce_transaction_opening_date() FROM PUBLIC,anon,authenticated,service_role;

-- Liquid account overdrafts are permitted; keep date and account-access checks in place.
CREATE OR REPLACE FUNCTION private.validate_dated_transaction_balance()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog,public,private,pg_temp AS $$
DECLARE v_date date; v_account record;
BEGIN
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  IF NEW.created_at IS NULL THEN RAISE EXCEPTION 'Transaction date is required' USING ERRCODE='22023'; END IF;
  v_date := (NEW.created_at AT TIME ZONE 'Asia/Kolkata')::date;
  IF NEW.from_account_id IS NOT NULL THEN PERFORM private.require_account(NEW.owner_id,NEW.from_account_id); END IF;
  IF NEW.to_account_id IS NOT NULL THEN PERFORM private.require_account(NEW.owner_id,NEW.to_account_id); END IF;
  FOR v_account IN SELECT id,opening_date FROM public.accounts WHERE id=ANY(ARRAY[NEW.from_account_id,NEW.to_account_id]::uuid[]) ORDER BY id FOR UPDATE LOOP
    IF v_date<v_account.opening_date THEN RAISE EXCEPTION 'Transaction date precedes account opening date (%)',v_account.opening_date USING ERRCODE='22023'; END IF;
  END LOOP;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.validate_dated_transaction_balance() FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION private.validate_dated_transaction_balance_at_commit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog,public,private,pg_temp AS $$
BEGIN RETURN NULL; END $$;
REVOKE ALL ON FUNCTION private.validate_dated_transaction_balance_at_commit() FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.accept_account_invite(p_account_member_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog,public,private,pg_temp AS $$
BEGIN
  UPDATE public.account_members SET status='ACCEPTED',accepted_at=now()
   WHERE id=p_account_member_id AND profile_id=auth.uid() AND status='PENDING';
  IF NOT FOUND THEN RAISE EXCEPTION 'Account invitation is not available' USING ERRCODE='42501'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.accept_account_invite(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.accept_account_invite(uuid) TO authenticated;

CREATE OR REPLACE VIEW public.account_balances WITH (security_invoker=true) AS
SELECT a.id,a.opening_balance
 + COALESCE((SELECT sum(t.amount) FROM public.transactions t WHERE t.to_account_id=a.id AND t.status='COMPLETED' AND (t.created_at AT TIME ZONE 'Asia/Kolkata')::date>=a.opening_date),0::numeric)
 - COALESCE((SELECT sum(t.amount+COALESCE(t.fee_amount,0)) FROM public.transactions t WHERE t.from_account_id=a.id AND t.status='COMPLETED' AND (t.created_at AT TIME ZONE 'Asia/Kolkata')::date>=a.opening_date),0::numeric) AS balance
FROM public.accounts a;
GRANT SELECT ON public.account_balances TO authenticated;
NOTIFY pgrst,'reload schema';
