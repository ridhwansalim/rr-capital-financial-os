-- RR Capital Requirements 5 & 6 live-schema reconciliation bundle.
-- Intended for the verified existing hosted schema, not a fresh database.
-- Reviewed against the linked project: account profile columns, shared-credit
-- tables, and joint-account policies already exist. This bundle reapplies the
-- latest account ownership policies and the Req 5/6 function/trigger changes.
-- Transaction rows have owner/initiator RLS policies, but direct authenticated
-- table writes stay revoked by the ledger hardening migration. All app writes
-- use the idempotent, owner-checked post_ledger_transaction RPC.
BEGIN;

-- Reassert owner-scoped account writes while preserving joint account reads.
DROP POLICY IF EXISTS accounts_insert_owner ON public.accounts;
CREATE POLICY accounts_insert_owner ON public.accounts FOR INSERT TO authenticated
  WITH CHECK (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS accounts_update_owner ON public.accounts;
CREATE POLICY accounts_update_owner ON public.accounts FOR UPDATE TO authenticated
  USING (owner_id = (SELECT auth.uid()))
  WITH CHECK (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS accounts_delete_owner ON public.accounts;
CREATE POLICY accounts_delete_owner ON public.accounts FOR DELETE TO authenticated
  USING (owner_id = (SELECT auth.uid()));

-- Keep joint-account access checks on transaction writes. The authenticated
-- table role remains SELECT-only; these predicates are defense-in-depth and
-- must remain in place if table write grants are changed in a later migration.
DROP POLICY IF EXISTS transactions_insert_self_or_joint_account ON public.transactions;
CREATE POLICY transactions_insert_self_or_joint_account ON public.transactions
  FOR INSERT TO authenticated WITH CHECK (
    owner_id = (SELECT auth.uid())
    AND initiator_profile_id = (SELECT auth.uid())
    AND (from_account_id IS NULL OR private.can_access_account(from_account_id, (SELECT auth.uid())))
    AND (to_account_id IS NULL OR private.can_access_account(to_account_id, (SELECT auth.uid())))
  );
DROP POLICY IF EXISTS transactions_update_own ON public.transactions;
CREATE POLICY transactions_update_own ON public.transactions
  FOR UPDATE TO authenticated
  USING (owner_id = (SELECT auth.uid()))
  WITH CHECK (
    owner_id = (SELECT auth.uid())
    AND initiator_profile_id = (SELECT auth.uid())
  );

REVOKE ALL ON TABLE public.transactions FROM anon, authenticated;
GRANT SELECT ON TABLE public.transactions TO authenticated;
REVOKE ALL ON FUNCTION public.post_ledger_transaction(
  uuid,uuid,uuid,numeric,numeric,text,timestamptz,uuid,uuid,uuid,text
) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.post_ledger_transaction(
  uuid,uuid,uuid,numeric,numeric,text,timestamptz,uuid,uuid,uuid,text
) TO authenticated;


-- Source: 20261006123000_enforce_shared_credit_pool_timelines.sql

CREATE OR REPLACE FUNCTION private.validate_account_credit_group()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog,public,private,pg_temp AS $$
DECLARE v_owner uuid; v_limit numeric;
BEGIN
  IF NEW.credit_limit_group_id IS NULL THEN RETURN NEW; END IF;
  SELECT owner_id,credit_limit INTO v_owner,v_limit FROM public.shared_credit_limit_groups WHERE id=NEW.credit_limit_group_id;
  IF NOT FOUND OR v_owner IS DISTINCT FROM NEW.owner_id OR NEW.type NOT IN ('credit','credit_card','pay_later') THEN
    RAISE EXCEPTION 'Shared credit pool must belong to the account owner and a credit-line account' USING ERRCODE='42501';
  END IF;
  NEW.credit_limit := v_limit;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.validate_account_credit_group() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS validate_account_credit_group ON public.accounts;
CREATE TRIGGER validate_account_credit_group BEFORE INSERT OR UPDATE OF credit_limit_group_id,owner_id,type
ON public.accounts FOR EACH ROW EXECUTE FUNCTION private.validate_account_credit_group();

CREATE OR REPLACE FUNCTION private.assert_account_credit_timeline(
  p_account_id uuid,
  p_excluded_transaction_id uuid DEFAULT NULL,
  p_candidate_status text DEFAULT NULL,
  p_candidate_from uuid DEFAULT NULL,
  p_candidate_to uuid DEFAULT NULL,
  p_candidate_amount numeric DEFAULT NULL,
  p_candidate_fee numeric DEFAULT NULL,
  p_candidate_created_at timestamptz DEFAULT NULL
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog,public,private,pg_temp AS $$
DECLARE
  v_group uuid; v_type text; v_limit numeric; v_opening numeric; v_account_ids uuid[];
  v_minimum numeric;
BEGIN
  SELECT credit_limit_group_id,type INTO v_group,v_type FROM public.accounts WHERE id=p_account_id FOR UPDATE;
  IF NOT FOUND OR v_type NOT IN ('credit','credit_card','pay_later') THEN RETURN; END IF;
  IF v_group IS NULL THEN
    SELECT ARRAY[p_account_id],credit_limit,opening_balance
      INTO v_account_ids,v_limit,v_opening FROM public.accounts WHERE id=p_account_id;
  ELSE
    -- Lock member rows separately; PostgreSQL does not allow FOR UPDATE on
    -- aggregate queries. The ordered lock also serializes competing charges.
    PERFORM id FROM public.accounts WHERE credit_limit_group_id=v_group ORDER BY id FOR UPDATE;
    SELECT array_agg(id ORDER BY id), sum(opening_balance)
      INTO v_account_ids,v_opening FROM public.accounts WHERE credit_limit_group_id=v_group;
    SELECT credit_limit INTO v_limit FROM public.shared_credit_limit_groups WHERE id=v_group FOR UPDATE;
  END IF;

  WITH events AS (
    SELECT t.created_at AS occurred_at,
      sum(CASE WHEN t.to_account_id=ANY(v_account_ids) THEN t.amount ELSE 0 END
        - CASE WHEN t.from_account_id=ANY(v_account_ids) THEN t.amount+COALESCE(t.fee_amount,0) ELSE 0 END) AS delta
    FROM public.transactions t
    WHERE t.status='COMPLETED' AND t.id IS DISTINCT FROM p_excluded_transaction_id
      AND (t.from_account_id=ANY(v_account_ids) OR t.to_account_id=ANY(v_account_ids))
      AND EXISTS (
        SELECT 1 FROM public.accounts a
         WHERE (a.id=t.from_account_id OR a.id=t.to_account_id)
           AND a.id=ANY(v_account_ids)
           AND (t.created_at AT TIME ZONE 'Asia/Kolkata')::date>=a.opening_date
      )
    GROUP BY t.created_at
    UNION ALL
    SELECT p_candidate_created_at,
      sum(CASE WHEN p_candidate_to=ANY(v_account_ids) THEN p_candidate_amount ELSE 0 END
        - CASE WHEN p_candidate_from=ANY(v_account_ids) THEN p_candidate_amount+COALESCE(p_candidate_fee,0) ELSE 0 END)
    WHERE p_candidate_status='COMPLETED'
      AND (p_candidate_from=ANY(v_account_ids) OR p_candidate_to=ANY(v_account_ids))
      AND NOT EXISTS (SELECT 1 FROM public.accounts a WHERE a.id=ANY(v_account_ids)
        AND (a.id=p_candidate_from OR a.id=p_candidate_to)
        AND (p_candidate_created_at AT TIME ZONE 'Asia/Kolkata')::date<a.opening_date)
  ), moments AS (
    SELECT occurred_at,delta<0 AS charge,sum(delta) AS delta
      FROM events GROUP BY occurred_at,(delta<0)
  ), running AS (
    SELECT v_opening+sum(delta) OVER (ORDER BY occurred_at,charge DESC ROWS UNBOUNDED PRECEDING) AS balance
      FROM moments
  )
  SELECT min(balance) INTO v_minimum FROM running;
  IF COALESCE(v_minimum,v_opening)<-v_limit THEN
    RAISE EXCEPTION 'Transaction would exceed the account credit pool at that date' USING ERRCODE='22023';
  END IF;
END $$;
REVOKE ALL ON FUNCTION private.assert_account_credit_timeline(uuid,uuid,text,uuid,uuid,numeric,numeric,timestamptz)
  FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.validate_account_credit_timeline()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog,public,private,pg_temp AS $$
DECLARE v_ids uuid[]; v_status text; v_from uuid; v_to uuid; v_amount numeric; v_fee numeric; v_date timestamptz; v_excluded uuid; v_id uuid;
BEGIN
  IF TG_OP='INSERT' THEN
    v_ids:=ARRAY[NEW.from_account_id,NEW.to_account_id]::uuid[];
    v_status:=NEW.status; v_from:=NEW.from_account_id; v_to:=NEW.to_account_id; v_amount:=NEW.amount; v_fee:=NEW.fee_amount; v_date:=NEW.created_at;
  ELSIF TG_OP='UPDATE' THEN
    v_ids:=ARRAY[OLD.from_account_id,OLD.to_account_id,NEW.from_account_id,NEW.to_account_id]::uuid[];
    v_excluded:=OLD.id; v_status:=NEW.status; v_from:=NEW.from_account_id; v_to:=NEW.to_account_id; v_amount:=NEW.amount; v_fee:=NEW.fee_amount; v_date:=NEW.created_at;
  ELSE
    v_ids:=ARRAY[OLD.from_account_id,OLD.to_account_id]::uuid[]; v_excluded:=OLD.id;
  END IF;
  FOR v_id IN SELECT DISTINCT x FROM unnest(v_ids) AS x WHERE x IS NOT NULL LOOP
    PERFORM private.assert_account_credit_timeline(v_id,v_excluded,v_status,v_from,v_to,v_amount,v_fee,v_date);
  END LOOP;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.validate_account_credit_timeline() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS zz_validate_account_credit_timeline ON public.transactions;
CREATE TRIGGER zz_validate_account_credit_timeline BEFORE INSERT OR UPDATE OR DELETE ON public.transactions
FOR EACH ROW EXECUTE FUNCTION private.validate_account_credit_timeline();

CREATE OR REPLACE FUNCTION private.validate_shared_credit_limit_update()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog,public,private,pg_temp AS $$
DECLARE v_id uuid;
BEGIN
  IF NEW.credit_limit IS DISTINCT FROM OLD.credit_limit THEN
    FOR v_id IN SELECT id FROM public.accounts WHERE credit_limit_group_id=NEW.id ORDER BY id LOOP
      PERFORM private.assert_account_credit_timeline(v_id);
    END LOOP;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.validate_shared_credit_limit_update() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS validate_shared_credit_limit_update ON public.shared_credit_limit_groups;
CREATE CONSTRAINT TRIGGER validate_shared_credit_limit_update AFTER UPDATE OF credit_limit ON public.shared_credit_limit_groups
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.validate_shared_credit_limit_update();

-- Source: 20261006130000_fix_shared_credit_pool_row_locking.sql

CREATE OR REPLACE FUNCTION private.assert_account_credit_timeline(
  p_account_id uuid,
  p_excluded_transaction_id uuid DEFAULT NULL,
  p_candidate_status text DEFAULT NULL,
  p_candidate_from uuid DEFAULT NULL,
  p_candidate_to uuid DEFAULT NULL,
  p_candidate_amount numeric DEFAULT NULL,
  p_candidate_fee numeric DEFAULT NULL,
  p_candidate_created_at timestamptz DEFAULT NULL
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog,public,private,pg_temp AS $$
DECLARE
  v_group uuid; v_type text; v_limit numeric; v_opening numeric; v_account_ids uuid[];
  v_minimum numeric;
BEGIN
  SELECT credit_limit_group_id,type INTO v_group,v_type FROM public.accounts WHERE id=p_account_id FOR UPDATE;
  IF NOT FOUND OR v_type NOT IN ('credit','credit_card','pay_later') THEN RETURN; END IF;
  IF v_group IS NULL THEN
    SELECT ARRAY[p_account_id],credit_limit,opening_balance
      INTO v_account_ids,v_limit,v_opening FROM public.accounts WHERE id=p_account_id;
  ELSE
    PERFORM id FROM public.accounts WHERE credit_limit_group_id=v_group ORDER BY id FOR UPDATE;
    SELECT array_agg(id ORDER BY id),sum(opening_balance)
      INTO v_account_ids,v_opening FROM public.accounts WHERE credit_limit_group_id=v_group;
    SELECT credit_limit INTO v_limit FROM public.shared_credit_limit_groups WHERE id=v_group FOR UPDATE;
  END IF;

  WITH events AS (
    SELECT t.created_at AS occurred_at,
      sum(CASE WHEN t.to_account_id=ANY(v_account_ids) THEN t.amount ELSE 0 END
        - CASE WHEN t.from_account_id=ANY(v_account_ids) THEN t.amount+COALESCE(t.fee_amount,0) ELSE 0 END) AS delta
    FROM public.transactions t
    WHERE t.status='COMPLETED' AND t.id IS DISTINCT FROM p_excluded_transaction_id
      AND (t.from_account_id=ANY(v_account_ids) OR t.to_account_id=ANY(v_account_ids))
      AND EXISTS (
        SELECT 1 FROM public.accounts a
         WHERE a.id=ANY(v_account_ids)
           AND (a.id=t.from_account_id OR a.id=t.to_account_id)
           AND (t.created_at AT TIME ZONE 'Asia/Kolkata')::date>=a.opening_date
      )
    GROUP BY t.created_at
    UNION ALL
    SELECT p_candidate_created_at,
      sum(CASE WHEN p_candidate_to=ANY(v_account_ids) THEN p_candidate_amount ELSE 0 END
        - CASE WHEN p_candidate_from=ANY(v_account_ids) THEN p_candidate_amount+COALESCE(p_candidate_fee,0) ELSE 0 END)
    WHERE p_candidate_status='COMPLETED'
      AND (p_candidate_from=ANY(v_account_ids) OR p_candidate_to=ANY(v_account_ids))
      AND NOT EXISTS (SELECT 1 FROM public.accounts a WHERE a.id=ANY(v_account_ids)
        AND (a.id=p_candidate_from OR a.id=p_candidate_to)
        AND (p_candidate_created_at AT TIME ZONE 'Asia/Kolkata')::date<a.opening_date)
  ), moments AS (
    SELECT occurred_at,delta<0 AS charge,sum(delta) AS delta
      FROM events GROUP BY occurred_at,(delta<0)
  ), running AS (
    SELECT v_opening+sum(delta) OVER (ORDER BY occurred_at,charge DESC ROWS UNBOUNDED PRECEDING) AS balance
      FROM moments
  )
  SELECT min(balance) INTO v_minimum FROM running;
  IF COALESCE(v_minimum,v_opening)<-v_limit THEN
    RAISE EXCEPTION 'Transaction would exceed the account credit pool at that date' USING ERRCODE='22023';
  END IF;
END $$;
REVOKE ALL ON FUNCTION private.assert_account_credit_timeline(uuid,uuid,text,uuid,uuid,numeric,numeric,timestamptz)
  FROM PUBLIC,anon,authenticated,service_role;

-- Source: 20261006150000_permit_liquid_account_overdrafts.sql

-- Liquid account overdrafts are valid account positions. Preserve the account
-- ownership and opening-date checks in the transaction trigger, along with
-- the separate credit-line limit validator, but remove the historical floor.
CREATE OR REPLACE FUNCTION private.assert_liquid_account_timeline(
  p_owner_id uuid,
  p_account_id uuid,
  p_excluded_transaction_id uuid DEFAULT NULL,
  p_candidate_status text DEFAULT NULL,
  p_candidate_from uuid DEFAULT NULL,
  p_candidate_to uuid DEFAULT NULL,
  p_candidate_amount numeric DEFAULT NULL,
  p_candidate_fee numeric DEFAULT NULL,
  p_candidate_created_at timestamptz DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $$
BEGIN
  -- Retained as a no-op because existing trigger functions call this helper.
  -- Account access and dated opening-position checks run independently.
  RETURN;
END;
$$;

REVOKE ALL ON FUNCTION private.assert_liquid_account_timeline(
  uuid,uuid,uuid,text,uuid,uuid,numeric,numeric,timestamptz
) FROM PUBLIC, anon, authenticated, service_role;

-- Source: 20261007130000_fix_account_opening_balance_adjustment_double_count.sql

-- Keep the original opening baseline and represent edits as one ledger row.
-- account_balances adds opening_balance and completed transactions, so writing
-- the new balance into both places would apply the difference twice.
CREATE OR REPLACE FUNCTION public.update_account_profile_and_adjustment(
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
  p_adjustment numeric DEFAULT 0,
  p_link_credit_account_id uuid DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog,public,private,pg_temp AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_account public.accounts%ROWTYPE;
  v_linked public.accounts%ROWTYPE;
  v_transaction_id uuid;
  v_delta numeric := round(COALESCE(p_adjustment,0),2);
  v_opening_baseline numeric;
  v_has_history boolean;
  v_group_limit numeric;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
  SELECT * INTO v_account FROM public.accounts WHERE id=p_account_id AND owner_id=v_actor FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Account not found or not owned by the current user' USING ERRCODE='42501'; END IF;
  v_opening_baseline := v_account.opening_balance;
  IF v_account.type IN ('credit','credit_card','pay_later') AND p_type NOT IN ('credit','credit_card','pay_later') THEN
    v_opening_baseline := abs(v_opening_baseline);
  ELSIF v_account.type NOT IN ('credit','credit_card','pay_later') AND p_type IN ('credit','credit_card','pay_later') THEN
    v_opening_baseline := -abs(v_opening_baseline);
  END IF;
  IF NULLIF(btrim(p_name),'') IS NULL OR NULLIF(btrim(p_type),'') IS NULL THEN
    RAISE EXCEPTION 'Account name and type are required' USING ERRCODE='22023';
  END IF;
  IF p_statement_day IS NOT NULL AND p_statement_day NOT BETWEEN 1 AND 31 THEN RAISE EXCEPTION 'Statement day must be between 1 and 31' USING ERRCODE='22023'; END IF;
  IF p_due_day IS NOT NULL AND p_due_day NOT BETWEEN 1 AND 31 THEN RAISE EXCEPTION 'Due day must be between 1 and 31' USING ERRCODE='22023'; END IF;
  IF p_credit_limit < 0 THEN RAISE EXCEPTION 'Credit limit cannot be negative' USING ERRCODE='22023'; END IF;
  IF p_last_four IS NOT NULL AND p_last_four !~ '^[0-9]{4}$' THEN RAISE EXCEPTION 'Last four digits must contain exactly four numbers' USING ERRCODE='22023'; END IF;

  SELECT EXISTS (SELECT 1 FROM public.transactions t WHERE t.from_account_id=p_account_id OR t.to_account_id=p_account_id)
    INTO v_has_history;
  IF v_has_history AND (p_type IS DISTINCT FROM v_account.type OR p_opening_date IS DISTINCT FROM v_account.opening_date) THEN
    RAISE EXCEPTION 'Account type and tracking start are locked after ledger activity; use a balance correction transaction' USING ERRCODE='22023';
  END IF;
  IF NOT v_has_history AND p_opening_date IS NOT NULL AND p_opening_balance IS DISTINCT FROM v_opening_baseline THEN
    v_delta := v_delta + round(COALESCE(p_opening_balance,v_opening_baseline) - v_opening_baseline,2);
  END IF;

  IF p_credit_limit_group_id IS NOT NULL THEN
    SELECT credit_limit INTO v_group_limit FROM public.shared_credit_limit_groups
      WHERE id=p_credit_limit_group_id AND owner_id=v_actor FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Shared credit pool not found or not owned by the current user' USING ERRCODE='42501'; END IF;
  END IF;

  IF p_link_credit_account_id IS NOT NULL THEN
    IF p_link_credit_account_id=p_account_id THEN RAISE EXCEPTION 'Choose another card to share the limit' USING ERRCODE='22023'; END IF;
    SELECT * INTO v_linked FROM public.accounts WHERE id=p_link_credit_account_id AND owner_id=v_actor FOR UPDATE;
    IF NOT FOUND OR v_linked.type NOT IN ('credit','credit_card','pay_later') THEN
      RAISE EXCEPTION 'The selected account is not an eligible credit card' USING ERRCODE='22023';
    END IF;
    IF v_linked.credit_limit_group_id IS NOT NULL AND v_linked.credit_limit_group_id IS DISTINCT FROM p_credit_limit_group_id THEN
      RAISE EXCEPTION 'The selected card already belongs to another shared pool' USING ERRCODE='22023';
    END IF;
    IF p_credit_limit_group_id IS NULL THEN RAISE EXCEPTION 'Create or select a shared pool before linking a card' USING ERRCODE='22023'; END IF;
    UPDATE public.accounts SET credit_limit_group_id=p_credit_limit_group_id, credit_limit=v_group_limit WHERE id=v_linked.id;
  END IF;

  IF p_credit_limit_group_id IS NOT NULL THEN
    UPDATE public.shared_credit_limit_groups SET credit_limit=COALESCE(p_credit_limit,v_group_limit)
      WHERE id=p_credit_limit_group_id AND owner_id=v_actor;
    v_group_limit := COALESCE(p_credit_limit,v_group_limit);
  END IF;

  UPDATE public.accounts SET
    name=btrim(p_name), type=p_type, institution=NULLIF(btrim(p_institution),''),
    card_network=NULLIF(btrim(p_card_network),''), last_four=p_last_four,
    credit_limit=CASE WHEN p_credit_limit_group_id IS NOT NULL THEN v_group_limit ELSE COALESCE(p_credit_limit,0) END,
    credit_limit_group_id=p_credit_limit_group_id, statement_day=p_statement_day, due_day=p_due_day,
    notes=NULLIF(btrim(p_notes),''),
    -- Keep the immutable opening baseline. The difference is posted below and
    -- account_balances adds that completed transaction exactly once.
    opening_balance=CASE WHEN v_has_history THEN v_account.opening_balance ELSE v_opening_baseline END,
    opening_date=CASE WHEN v_has_history THEN v_account.opening_date ELSE COALESCE(p_opening_date,v_account.opening_date) END
  WHERE id=p_account_id;

  IF v_delta <> 0 THEN
    IF abs(v_delta) > 1000000000000 THEN RAISE EXCEPTION 'Balance correction is too large' USING ERRCODE='22023'; END IF;
    INSERT INTO public.transactions (
      owner_id, initiator_profile_id, from_account_id, to_account_id, amount, fee_amount,
      description, status, created_at
    ) VALUES (
      v_actor, v_actor,
      CASE WHEN v_delta < 0 THEN p_account_id ELSE NULL END,
      CASE WHEN v_delta > 0 THEN p_account_id ELSE NULL END,
      abs(v_delta), 0,
      'Balance adjustment - ' || btrim(p_name), 'COMPLETED', now()
    ) RETURNING id INTO v_transaction_id;
  END IF;
  RETURN v_transaction_id;
END;
$$;

REVOKE ALL ON FUNCTION public.update_account_profile_and_adjustment(uuid,text,text,text,text,text,numeric,uuid,smallint,smallint,text,numeric,date,numeric,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.update_account_profile_and_adjustment(uuid,text,text,text,text,text,numeric,uuid,smallint,smallint,text,numeric,date,numeric,uuid) TO authenticated;
NOTIFY pgrst,'reload schema';

-- Source: 20261007140000_allow_credit_line_overruns.sql

-- Credit limits remain visible for utilization and warning UI, but they are a
-- soft logging threshold. Bank fees/interest and statement-matching entries
-- must be recordable even when they take the outstanding amount over a limit.
-- Account ownership, opening-date, account-type, and ledger-shape guards stay
-- enforced by their independent transaction triggers.
DROP TRIGGER IF EXISTS z_validate_credit_line_limit ON public.transactions;
DROP TRIGGER IF EXISTS zz_validate_account_credit_timeline ON public.transactions;

NOTIFY pgrst, 'reload schema';

COMMIT;

