CREATE POLICY shared_credit_groups_member_read
ON public.shared_credit_limit_groups
FOR SELECT TO authenticated
USING (
  owner_id = auth.uid()
  OR EXISTS (
    SELECT 1
    FROM public.accounts a
    JOIN public.account_members m ON m.account_id = a.id
    WHERE a.credit_limit_group_id = shared_credit_limit_groups.id
      AND m.profile_id = auth.uid()
      AND m.status = 'ACCEPTED'
  )
);

CREATE OR REPLACE FUNCTION public.update_account_profile_and_adjustment(
  p_account_id uuid,
  p_name text,
  p_type text,
  p_institution text,
  p_card_network text,
  p_credit_limit numeric,
  p_credit_limit_group_id uuid,
  p_statement_day smallint,
  p_due_day smallint,
  p_notes text,
  p_opening_balance numeric,
  p_opening_date date,
  p_adjustment numeric DEFAULT 0
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog,public,private,pg_temp AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_account public.accounts%ROWTYPE;
  v_transaction_id uuid;
  v_delta numeric := round(COALESCE(p_adjustment,0),2);
  v_has_history boolean;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
  SELECT * INTO v_account FROM public.accounts WHERE id=p_account_id AND owner_id=v_actor FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Account not found or not owned by the current user' USING ERRCODE='42501'; END IF;
  IF NULLIF(btrim(p_name),'') IS NULL OR NULLIF(btrim(p_type),'') IS NULL THEN
    RAISE EXCEPTION 'Account name and type are required' USING ERRCODE='22023';
  END IF;
  IF p_statement_day IS NOT NULL AND p_statement_day NOT BETWEEN 1 AND 31 THEN RAISE EXCEPTION 'Statement day must be between 1 and 31' USING ERRCODE='22023'; END IF;
  IF p_due_day IS NOT NULL AND p_due_day NOT BETWEEN 1 AND 31 THEN RAISE EXCEPTION 'Due day must be between 1 and 31' USING ERRCODE='22023'; END IF;
  IF p_credit_limit < 0 THEN RAISE EXCEPTION 'Credit limit cannot be negative' USING ERRCODE='22023'; END IF;

  SELECT EXISTS (SELECT 1 FROM public.transactions t WHERE t.from_account_id=p_account_id OR t.to_account_id=p_account_id)
    INTO v_has_history;
  IF v_has_history AND (p_type IS DISTINCT FROM v_account.type OR p_opening_balance IS DISTINCT FROM v_account.opening_balance OR p_opening_date IS DISTINCT FROM v_account.opening_date) THEN
    RAISE EXCEPTION 'Account type and starting balance are locked after ledger activity; use a balance correction transaction' USING ERRCODE='22023';
  END IF;

  UPDATE public.accounts SET
    name=btrim(p_name), type=p_type, institution=NULLIF(btrim(p_institution),''),
    card_network=NULLIF(btrim(p_card_network),''), credit_limit=COALESCE(p_credit_limit,0),
    credit_limit_group_id=p_credit_limit_group_id, statement_day=p_statement_day, due_day=p_due_day,
    notes=NULLIF(btrim(p_notes),''), opening_balance=COALESCE(p_opening_balance,0), opening_date=COALESCE(p_opening_date,v_account.opening_date)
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
      'Balance adjustment · ' || btrim(p_name), 'COMPLETED', now()
    ) RETURNING id INTO v_transaction_id;
  END IF;
  RETURN v_transaction_id;
END;
$$;

REVOKE ALL ON FUNCTION public.update_account_profile_and_adjustment(uuid,text,text,text,text,numeric,uuid,smallint,smallint,text,numeric,date,numeric) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.update_account_profile_and_adjustment(uuid,text,text,text,text,numeric,uuid,smallint,smallint,text,numeric,date,numeric) TO authenticated;
