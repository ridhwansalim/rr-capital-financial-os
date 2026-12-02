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
