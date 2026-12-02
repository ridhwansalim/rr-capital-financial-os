LOCK TABLE public.savings_vaults IN ACCESS EXCLUSIVE MODE;
DO $guard$ BEGIN
 IF EXISTS(SELECT 1 FROM public.savings_vaults WHERE balance_mode <> 'separate') THEN
  RAISE EXCEPTION 'Existing account-backed vaults need an explicit balance migration';
 END IF;
END $guard$;
ALTER TABLE public.savings_vaults ALTER COLUMN balance_mode SET DEFAULT 'separate';
ALTER TABLE public.savings_vaults ADD CONSTRAINT savings_vaults_separate_only CHECK(balance_mode='separate');

CREATE OR REPLACE FUNCTION public.create_savings_vault(p_vault_id uuid, p_name text, p_balance_mode text, p_opening_balance numeric, p_opening_date date, p_target_amount numeric, p_target_date date, p_color text, p_icon text, p_exclude_from_liquidity boolean)
 RETURNS savings_vaults
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
  v_owner uuid := auth.uid();
  v_vault public.savings_vaults%ROWTYPE;
  v_previous_guard text := current_setting('rr.allow_vault_balance_update', true);
BEGIN
  IF v_owner IS NULL THEN RAISE EXCEPTION 'Sign in to create a savings vault.' USING ERRCODE = '42501'; END IF;
  IF p_vault_id IS NULL OR p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 80
     OR p_balance_mode IS NULL OR p_balance_mode <> 'separate'
     OR p_opening_balance IS NULL OR p_opening_balance < 0 OR p_opening_balance > 9999999999.99
     OR p_opening_balance <> round(p_opening_balance, 2)
     OR p_opening_date IS NULL OR p_opening_date > (statement_timestamp() AT TIME ZONE 'Asia/Kolkata')::date
     OR p_target_amount IS NULL OR p_target_amount < 0 OR p_target_amount > 9999999999.99
     OR p_target_amount <> round(p_target_amount, 2)
     OR (p_target_date IS NOT NULL AND p_target_amount <= 0)
     OR p_color IS NULL OR p_color NOT IN ('emerald','indigo','amber','rose','cyan','violet')
     OR p_icon IS NULL OR p_icon NOT IN ('vault','home','travel','health','security','gift')
     OR p_exclude_from_liquidity IS NULL THEN
    RAISE EXCEPTION 'Enter a valid vault name, opening amount, date and savings target.' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_vault_id::text, 0));
  SELECT * INTO v_vault FROM public.savings_vaults WHERE id = p_vault_id FOR UPDATE;
  IF FOUND THEN
    IF v_vault.user_id <> v_owner THEN RAISE EXCEPTION 'This vault request is unavailable.' USING ERRCODE = '42501'; END IF;
    IF ROW(v_vault.name,v_vault.balance_mode,v_vault.opening_balance,v_vault.opening_date,v_vault.target_amount,v_vault.target_date,v_vault.color,v_vault.icon,v_vault.exclude_from_liquidity)
       IS DISTINCT FROM ROW(btrim(p_name),p_balance_mode,p_opening_balance,p_opening_date,p_target_amount,p_target_date,p_color,p_icon,p_exclude_from_liquidity) THEN
      RAISE EXCEPTION 'This request was already used to create a different vault.' USING ERRCODE = '22023';
    END IF;
    RETURN v_vault;
  END IF;
  PERFORM set_config('rr.allow_vault_balance_update', 'on', true);
  INSERT INTO public.savings_vaults(id,user_id,name,balance_mode,opening_balance,opening_date,current_balance,target_amount,target_date,color,icon,exclude_from_liquidity)
    VALUES(p_vault_id,v_owner,btrim(p_name),p_balance_mode,p_opening_balance,p_opening_date,p_opening_balance,p_target_amount,p_target_date,p_color,p_icon,p_exclude_from_liquidity)
    RETURNING * INTO v_vault;
  PERFORM set_config('rr.allow_vault_balance_update', COALESCE(v_previous_guard,'off'), true);
  RETURN v_vault;
EXCEPTION WHEN OTHERS THEN
  PERFORM set_config('rr.allow_vault_balance_update', COALESCE(v_previous_guard,'off'), true);
  RAISE;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.guard_savings_vault_balance()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.current_balance <> 0 THEN
      RAISE EXCEPTION 'Withdraw the remaining vault balance before deleting it.' USING ERRCODE = '22023';
    END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF (NEW.current_balance <> 0 OR NEW.opening_balance <> 0 OR NEW.balance_mode <> 'separate' OR NEW.opening_date IS NOT NULL)
       AND current_setting('rr.allow_vault_balance_update', true) IS DISTINCT FROM 'on' THEN
      RAISE EXCEPTION 'Create an opening balance through the vault creation form.' USING ERRCODE = '42501';
    END IF;
  ELSE
    IF ROW(NEW.user_id, NEW.balance_mode, NEW.opening_balance, NEW.opening_date)
       IS DISTINCT FROM ROW(OLD.user_id, OLD.balance_mode, OLD.opening_balance, OLD.opening_date) THEN
      RAISE EXCEPTION 'Vault ownership, funding basis and opening position cannot be changed.' USING ERRCODE = '42501';
    END IF;
    IF NEW.current_balance IS DISTINCT FROM OLD.current_balance
       AND current_setting('rr.allow_vault_balance_update', true) IS DISTINCT FROM 'on' THEN
      RAISE EXCEPTION 'Vault balances must be changed through a contribution or withdrawal.' USING ERRCODE = '42501';
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$function$
;
ALTER TABLE private.emi_bank_action_requests ADD COLUMN interest_and_fees numeric NOT NULL DEFAULT 0 CHECK(interest_and_fees>=0);
CREATE OR REPLACE FUNCTION private.pay_loan_installment(p_request_id uuid, p_emi_id uuid, p_account_id uuid, p_expected_month integer, p_created_at timestamp with time zone, p_interest_and_fees numeric)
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
  IF p_interest_and_fees IS NULL OR p_interest_and_fees < 0 OR p_interest_and_fees > 999999999999.99 OR p_interest_and_fees <> round(p_interest_and_fees,2) THEN
    RAISE EXCEPTION 'Enter valid interest and fees, including zero when none apply' USING ERRCODE='22023';
  END IF;
  IF p_request_id IS NULL OR p_emi_id IS NULL OR p_account_id IS NULL OR p_created_at IS NULL THEN
    RAISE EXCEPTION 'Missing EMI payment details' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(v_owner::text || p_request_id::text, 0));
  SELECT * INTO v_previous FROM private.emi_bank_action_requests
   WHERE owner_id = v_owner AND request_id = p_request_id;
  IF FOUND THEN
    IF v_previous.interest_and_fees IS DISTINCT FROM p_interest_and_fees THEN
      RAISE EXCEPTION 'This payment request already has a different interest split' USING ERRCODE='23505';
    END IF;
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
  IF v_emi.type <> 'personal' OR v_emi.credit_account_id IS NULL OR NOT EXISTS(SELECT 1 FROM public.accounts WHERE id=v_emi.credit_account_id AND owner_id=v_owner AND type='loan') OR p_interest_and_fees > v_emi.amount THEN
    RAISE EXCEPTION 'Choose your own loan schedule and enter charges no greater than the payment' USING ERRCODE='22023';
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
    CASE WHEN p_interest_and_fees = v_emi.amount THEN NULL ELSE v_emi.credit_account_id END,
    CASE WHEN p_interest_and_fees = v_emi.amount THEN v_emi.amount ELSE v_emi.amount-p_interest_and_fees END,
    CASE WHEN p_interest_and_fees = v_emi.amount THEN 0 ELSE p_interest_and_fees END,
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
  INSERT INTO private.emi_bank_action_requests(owner_id, request_id, emi_id, account_id, month_number, transaction_date, transaction_id, credit_account_id, interest_and_fees)
  VALUES (v_owner, p_request_id, p_emi_id, p_account_id, p_expected_month, p_created_at, v_transaction_id,
          CASE WHEN v_emi.type = 'personal' THEN v_emi.credit_account_id ELSE NULL END, p_interest_and_fees);
  RETURN v_transaction_id;
END;
$function$
;

REVOKE ALL ON FUNCTION private.pay_loan_installment(uuid,uuid,uuid,integer,timestamptz,numeric) FROM PUBLIC, anon, authenticated, service_role;
CREATE FUNCTION public.pay_loan_installment(p_request_id uuid,p_emi_id uuid,p_account_id uuid,p_expected_month integer,p_created_at timestamptz,p_interest_and_fees numeric)
RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public,private,pg_temp
AS $fn$ SELECT private.pay_loan_installment(p_request_id,p_emi_id,p_account_id,p_expected_month,p_created_at,p_interest_and_fees) $fn$;
REVOKE ALL ON FUNCTION public.pay_loan_installment(uuid,uuid,uuid,integer,timestamptz,numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pay_loan_installment(uuid,uuid,uuid,integer,timestamptz,numeric) TO authenticated;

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
  IF v_emi.type='personal' AND EXISTS(SELECT 1 FROM public.accounts WHERE id=v_emi.credit_account_id AND type='loan') THEN
    RAISE EXCEPTION 'Use the updated loan payment form to record principal and interest separately' USING ERRCODE='22023';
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
