ALTER TABLE public.accounts
  ADD COLUMN loan_original_amount numeric(14,2),
  ADD COLUMN loan_started_on date,
  ADD COLUMN loan_ends_on date,
  ADD COLUMN loan_tenure_months smallint,
  ADD COLUMN loan_monthly_emi numeric(14,2),
  ADD COLUMN loan_interest_rate numeric(8,4),
  ADD COLUMN loan_interest_type text,
  ADD CONSTRAINT loan_original_amount_valid CHECK (loan_original_amount IS NULL OR loan_original_amount > 0 AND loan_original_amount <= 9999999999.99),
  ADD CONSTRAINT loan_tenure_valid CHECK (loan_tenure_months IS NULL OR loan_tenure_months BETWEEN 1 AND 600),
  ADD CONSTRAINT loan_emi_valid CHECK (loan_monthly_emi IS NULL OR loan_monthly_emi > 0 AND loan_monthly_emi <= 9999999999.99),
  ADD CONSTRAINT loan_interest_valid CHECK (loan_interest_rate IS NULL OR loan_interest_rate BETWEEN 0 AND 1000),
  ADD CONSTRAINT loan_interest_type_valid CHECK (loan_interest_type IS NULL OR loan_interest_type IN ('unknown','reducing','flat')),
  ADD CONSTRAINT loan_dates_valid CHECK (loan_started_on IS NULL OR loan_ends_on IS NULL OR loan_ends_on >= loan_started_on);

CREATE FUNCTION private.normalize_loan_terms()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $function$
BEGIN
  IF NEW.type <> 'loan' THEN
    NEW.loan_original_amount := NULL; NEW.loan_started_on := NULL; NEW.loan_ends_on := NULL;
    NEW.loan_tenure_months := NULL; NEW.loan_monthly_emi := NULL;
    NEW.loan_interest_rate := NULL; NEW.loan_interest_type := NULL;
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.normalize_loan_terms() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER normalize_loan_terms BEFORE INSERT OR UPDATE ON public.accounts
FOR EACH ROW EXECUTE FUNCTION private.normalize_loan_terms();

CREATE FUNCTION public.update_loan_account_details(p_profile jsonb, p_terms jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp AS $function$
DECLARE v_id uuid := (p_profile->>'p_account_id')::uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.accounts WHERE id=v_id AND owner_id=auth.uid()) THEN
    RAISE EXCEPTION 'Loan account is unavailable or not owned by you.' USING ERRCODE='42501';
  END IF;
  IF jsonb_typeof(p_profile) IS DISTINCT FROM 'object' OR jsonb_typeof(p_terms) IS DISTINCT FROM 'object'
     OR p_profile->>'p_type' IS DISTINCT FROM 'loan' THEN
    RAISE EXCEPTION 'Enter valid loan details.' USING ERRCODE='22023';
  END IF;
  PERFORM public.update_account_profile_and_adjustment_with_secondary_owner(
    p_account_id=>v_id, p_name=>p_profile->>'p_name', p_type=>'loan',
    p_institution=>p_profile->>'p_institution', p_card_network=>NULL,
    p_last_four=>p_profile->>'p_last_four', p_credit_limit=>0, p_credit_limit_group_id=>NULL,
    p_statement_day=>(p_profile->>'p_statement_day')::smallint,
    p_due_day=>(p_profile->>'p_due_day')::smallint, p_notes=>p_profile->>'p_notes',
    p_opening_balance=>(p_profile->>'p_opening_balance')::numeric,
    p_opening_date=>(p_profile->>'p_opening_date')::date,
    p_adjustment=>COALESCE((p_profile->>'p_adjustment')::numeric,0),
    p_link_credit_account_id=>NULL,
    p_secondary_owner_id=>(p_profile->>'p_secondary_owner_id')::uuid
  );
  UPDATE public.accounts SET
    loan_original_amount=(p_terms->>'loan_original_amount')::numeric,
    loan_started_on=(p_terms->>'loan_started_on')::date,
    loan_ends_on=(p_terms->>'loan_ends_on')::date,
    loan_tenure_months=(p_terms->>'loan_tenure_months')::smallint,
    loan_monthly_emi=(p_terms->>'loan_monthly_emi')::numeric,
    loan_interest_rate=(p_terms->>'loan_interest_rate')::numeric,
    loan_interest_type=p_terms->>'loan_interest_type'
  WHERE id=v_id AND owner_id=auth.uid();
END;
$function$;
REVOKE ALL ON FUNCTION public.update_loan_account_details(jsonb,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_loan_account_details(jsonb,jsonb) TO authenticated;
