-- Standalone lender liabilities use signed balances, without a revolving credit limit.
CREATE OR REPLACE FUNCTION private.validate_account_opening_position()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private', 'pg_temp'
AS $function$
DECLARE
  v_existing_balance numeric;
BEGIN
  IF NEW.type IS NULL THEN
    RAISE EXCEPTION 'Account type is required' USING ERRCODE = '22023';
  END IF;
  IF NEW.opening_date >
     (statement_timestamp() AT TIME ZONE 'Asia/Kolkata')::date THEN
    RAISE EXCEPTION 'Account opening date cannot be in the future' USING ERRCODE = '22023';
  END IF;

  -- Assets are positive and revolving-credit liabilities are negative.
  IF NEW.type IN ('credit', 'credit_card', 'pay_later') THEN
    IF NEW.opening_balance > 0 THEN
      RAISE EXCEPTION 'Credit-line opening balance must be zero or a negative outstanding amount'
        USING ERRCODE = '22023';
    END IF;
    IF NEW.credit_limit <= 0 THEN
      RAISE EXCEPTION 'A credit line needs a positive approved limit'
        USING ERRCODE = '22023';
    END IF;
    IF NEW.credit_limit > 0 AND -NEW.opening_balance > NEW.credit_limit THEN
      RAISE EXCEPTION 'Opening outstanding balance exceeds the approved credit limit'
        USING ERRCODE = '22023';
    END IF;
    IF TG_OP = 'UPDATE' AND
       (NEW.credit_limit IS DISTINCT FROM OLD.credit_limit OR
        NEW.type IS DISTINCT FROM OLD.type) AND NEW.credit_limit > 0 THEN
      SELECT balance INTO v_existing_balance FROM public.account_balances WHERE id = OLD.id;
      IF GREATEST(0, -COALESCE(v_existing_balance, NEW.opening_balance)) > NEW.credit_limit THEN
        RAISE EXCEPTION 'Approved credit limit cannot be lower than current outstanding balance'
          USING ERRCODE = '22023';
      END IF;
    END IF;
  ELSIF NEW.type = 'loan' THEN
    IF NEW.opening_balance > 0 THEN
      RAISE EXCEPTION 'Loan opening balance must be zero or a negative outstanding amount' USING ERRCODE = '22023';
    END IF;
    IF NEW.credit_limit <> 0 OR NEW.credit_limit_group_id IS NOT NULL THEN
      RAISE EXCEPTION 'Loan accounts cannot use a revolving credit limit or shared credit pool' USING ERRCODE = '22023';
    END IF;
  ELSIF NEW.opening_balance < 0 THEN
    RAISE EXCEPTION 'Bank, cash, and wallet opening balances cannot be negative'
      USING ERRCODE = '22023';
  END IF;

  IF TG_OP = 'UPDATE'
     AND ROW(NEW.opening_balance, NEW.opening_date)
         IS DISTINCT FROM ROW(OLD.opening_balance, OLD.opening_date)
     AND (
       EXISTS (SELECT 1 FROM public.transactions AS t
                WHERE t.from_account_id = OLD.id OR t.to_account_id = OLD.id)
       OR EXISTS (SELECT 1 FROM public.obligations AS o
                   WHERE o.initiator_account_id = OLD.id
                     AND o.status = 'PENDING_APPROVAL')
     ) THEN
    RAISE EXCEPTION 'Opening balance and date are locked while referenced by ledger history or a pending debt request'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.update_account_profile_and_adjustment(p_account_id uuid, p_name text, p_type text, p_institution text, p_card_network text, p_last_four text, p_credit_limit numeric, p_credit_limit_group_id uuid, p_statement_day smallint, p_due_day smallint, p_notes text, p_opening_balance numeric, p_opening_date date, p_adjustment numeric DEFAULT 0, p_link_credit_account_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private', 'pg_temp'
AS $function$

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

  IF v_account.type IN ('credit','credit_card','pay_later','loan') AND p_type NOT IN ('credit','credit_card','pay_later','loan') THEN

    v_opening_baseline := abs(v_opening_baseline);

  ELSIF v_account.type NOT IN ('credit','credit_card','pay_later','loan') AND p_type IN ('credit','credit_card','pay_later','loan') THEN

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

$function$
;

CREATE OR REPLACE FUNCTION private.pay_bank_emi(p_request_id uuid, p_emi_id uuid, p_account_id uuid, p_expected_month integer, p_created_at timestamp with time zone)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private', 'pg_temp'
AS $function$
DECLARE
  v_owner uuid := private.require_user();
  v_emi public.recurring_emis%ROWTYPE;
  v_account_opening_date date;
  v_previous private.emi_bank_action_requests%ROWTYPE;
  v_occurrence private.installment_occurrences%ROWTYPE;
  v_progress integer;
  v_total_months integer;
  v_transaction_id uuid;
BEGIN
  IF p_request_id IS NULL OR p_emi_id IS NULL OR p_account_id IS NULL OR p_created_at IS NULL THEN
    RAISE EXCEPTION 'Missing EMI payment details' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(v_owner::text || p_request_id::text, 0));
  SELECT * INTO v_previous FROM private.emi_bank_action_requests
   WHERE owner_id = v_owner AND request_id = p_request_id;
  IF FOUND THEN
    IF v_previous.emi_id <> p_emi_id OR v_previous.account_id <> p_account_id
       OR v_previous.month_number IS DISTINCT FROM p_expected_month
       OR v_previous.transaction_date IS DISTINCT FROM p_created_at THEN
      RAISE EXCEPTION 'Request ID was already used for different EMI data' USING ERRCODE = '23505';
    END IF;
    IF EXISTS (SELECT 1 FROM public.recurring_emis
                WHERE id = p_emi_id AND credit_account_id IS DISTINCT FROM v_previous.credit_account_id) THEN
      RAISE EXCEPTION 'Linked EMI destination changed after this payment request' USING ERRCODE = '23505';
    END IF;
    RETURN v_previous.transaction_id;
  END IF;
  IF EXISTS (SELECT 1 FROM public.transactions WHERE owner_id = v_owner AND client_request_id = p_request_id) THEN
    RAISE EXCEPTION 'Request ID already belongs to another transaction' USING ERRCODE = '23505';
  END IF;
  SELECT * INTO v_emi FROM public.recurring_emis
   WHERE id = p_emi_id AND status = 'ACTIVE'
     AND (owner_id = v_owner OR counterparty_profile_id = v_owner) FOR UPDATE;
  IF NOT FOUND OR NOT ((v_emi.type IN ('personal', 'lent') AND v_emi.owner_id = v_owner)
          OR (v_emi.type = 'borrowed' AND v_emi.counterparty_profile_id = v_owner)) THEN
    RAISE EXCEPTION 'EMI is unavailable to this bank payer' USING ERRCODE = '42501';
  END IF;
  SELECT opening_date INTO v_account_opening_date FROM public.accounts
   WHERE id = p_account_id AND owner_id = v_owner FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment account is unavailable' USING ERRCODE = '42501'; END IF;
  IF (p_created_at AT TIME ZONE 'Asia/Kolkata')::date < v_account_opening_date THEN
    RAISE EXCEPTION 'Payment date precedes account opening date (%)', v_account_opening_date USING ERRCODE = '22023';
  END IF;
  IF v_emi.type = 'personal' AND v_emi.credit_account_id IS NOT NULL THEN
    IF v_emi.credit_account_id = p_account_id OR NOT EXISTS (
      SELECT 1 FROM public.accounts WHERE id = v_emi.credit_account_id AND owner_id = v_owner
        AND type IN ('credit', 'credit_card', 'pay_later', 'loan')
    ) THEN
      RAISE EXCEPTION 'Linked EMI destination is unavailable' USING ERRCODE = '42501';
    END IF;
  END IF;
  v_progress := CASE WHEN v_emi.owner_id = v_owner THEN COALESCE(v_emi.owner_months_paid, 0)
                     ELSE COALESCE(v_emi.counterparty_months_paid, 0) END;
  IF v_emi.type = 'personal' THEN
    SELECT * INTO v_occurrence FROM private.installment_occurrences
     WHERE schedule_kind = 'BANK_EMI' AND schedule_id = p_emi_id
       AND owner_id = v_owner AND installment_number = p_expected_month FOR UPDATE;
    IF NOT FOUND OR v_occurrence.status = 'PAID'
       OR (v_occurrence.status = 'UNCONFIRMED' AND v_occurrence.due_date < (statement_timestamp() AT TIME ZONE 'Asia/Kolkata')::date) THEN
      RAISE EXCEPTION 'Choose an unpaid installment; confirm past installment history first' USING ERRCODE = '22023';
    END IF;
  ELSE
    v_total_months := CASE WHEN v_emi.end_date IS NULL THEN 1
      ELSE private.installment_count_through_date(v_emi.start_date, v_emi.end_date) END;
    IF p_expected_month IS DISTINCT FROM v_progress + 1 OR p_expected_month > v_total_months THEN
      RAISE EXCEPTION 'EMI installment is unavailable or already paid' USING ERRCODE = '22023';
    END IF;
  END IF;
  v_transaction_id := private.post_ledger_transaction(
    p_request_id, p_account_id,
    CASE WHEN v_emi.type = 'personal' THEN v_emi.credit_account_id ELSE NULL END,
    v_emi.amount, 0,
    format('Bank EMI Installment: %s (Month %s)', v_emi.name, p_expected_month),
    p_created_at, NULL, NULL, NULL, NULL);
  IF v_emi.type = 'personal' THEN
    UPDATE private.installment_occurrences SET status = 'PAID', historical = false,
      transaction_id = v_transaction_id, updated_at = now()
     WHERE schedule_kind = 'BANK_EMI' AND schedule_id = p_emi_id AND installment_number = p_expected_month;
    SELECT count(*)::integer INTO v_progress FROM private.installment_occurrences
     WHERE schedule_kind = 'BANK_EMI' AND schedule_id = p_emi_id AND status = 'PAID';
  ELSE v_progress := p_expected_month; END IF;
  IF v_emi.owner_id = v_owner THEN
    UPDATE public.recurring_emis SET owner_months_paid = v_progress WHERE id = p_emi_id;
  ELSE
    UPDATE public.recurring_emis SET counterparty_months_paid = v_progress WHERE id = p_emi_id;
  END IF;
  INSERT INTO private.emi_bank_action_requests(owner_id, request_id, emi_id, account_id, month_number, transaction_date, transaction_id, credit_account_id)
  VALUES (v_owner, p_request_id, p_emi_id, p_account_id, p_expected_month, p_created_at, v_transaction_id,
          CASE WHEN v_emi.type = 'personal' THEN v_emi.credit_account_id ELSE NULL END);
  RETURN v_transaction_id;
END;
$function$
;

CREATE OR REPLACE FUNCTION private.enforce_personal_emi_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
  IF current_user IN ('postgres', 'service_role') THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' AND current_user = 'authenticated'
     AND NEW.owner_id = (SELECT auth.uid()) AND NEW.type = 'personal'
     AND NEW.counterparty_profile_id IS NULL AND NEW.shadow_contact_id IS NULL
     AND NEW.related_obligation_id IS NULL AND NEW.status = 'ACTIVE'
     AND NEW.amount > 0 AND NEW.amount = round(NEW.amount, 2)
     AND (NEW.end_date IS NULL OR NEW.end_date >= NEW.start_date)
     AND COALESCE(NEW.owner_months_paid, 0) = 0
     AND COALESCE(NEW.counterparty_months_paid, 0) = 0 THEN
    IF (NEW.initiator_account_id IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM public.accounts WHERE id = NEW.initiator_account_id AND owner_id = NEW.owner_id))
       OR (NEW.account_id IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM public.accounts WHERE id = NEW.account_id AND owner_id = NEW.owner_id)) THEN
      RAISE EXCEPTION 'EMI account does not belong to you' USING ERRCODE = '42501';
    END IF;
    IF NEW.credit_account_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.accounts
       WHERE id = NEW.credit_account_id AND owner_id = NEW.owner_id
         AND type IN ('credit', 'credit_card', 'pay_later', 'loan')
    ) THEN
      RAISE EXCEPTION 'EMI repayment account must be your own loan, credit card or Pay Later account'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Use the supported EMI action for this change' USING ERRCODE = '42501';
END;
$function$
;
