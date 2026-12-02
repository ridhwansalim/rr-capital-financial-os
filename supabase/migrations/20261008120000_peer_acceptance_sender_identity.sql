-- Peer acceptance creates a mirrored ledger row for the initiator and one for
-- the accepting user. Existing account and transaction guards correctly bind
-- each ledger row to auth.uid(), so temporarily use the validated initiator
-- identity only while validating and writing that initiator's row. Restore the
-- receiver identity before writing the receiver row or changing workflow state.

CREATE OR REPLACE FUNCTION private.accept_p2p_request(
  p_obligation_id uuid,
  p_receiver_user_id uuid,
  p_receiver_account_id uuid
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $$
DECLARE
  v_user uuid := private.require_user();
  v_obligation public.obligations%ROWTYPE;
  v_creator_transaction_id uuid;
  v_receiver_transaction_id uuid;
BEGIN
  IF p_receiver_user_id IS DISTINCT FROM v_user THEN
    RAISE EXCEPTION 'Caller cannot act for another user' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_obligation
    FROM public.obligations
   WHERE id = p_obligation_id
     AND owner_id <> v_user
     AND (creditor_profile_id = v_user OR debtor_profile_id = v_user)
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Request unavailable' USING ERRCODE = '42501';
  END IF;

  PERFORM private.require_account(v_user, p_receiver_account_id);
  IF v_obligation.status = 'ACCEPTED'
     AND v_obligation.receiver_account_id = p_receiver_account_id THEN
    RETURN;
  END IF;
  IF v_obligation.status IS DISTINCT FROM 'PENDING_APPROVAL' THEN
    RAISE EXCEPTION 'Request is not pending' USING ERRCODE = '42501';
  END IF;
  PERFORM private.require_amount(v_obligation.amount);

  -- The routine has already established that the caller is the counterparty,
  -- the obligation is pending, and the initiator owns this source account.
  -- These transaction-local claims let existing owner-bound triggers validate
  -- the initiator-side mirror row without weakening their general RLS boundary.
  PERFORM set_config('request.jwt.claim.sub', v_obligation.owner_id::text, true);
  PERFORM private.require_account(v_obligation.owner_id, v_obligation.initiator_account_id);

  INSERT INTO public.transactions (
    owner_id, initiator_profile_id, from_account_id, to_account_id,
    amount, description, status, tagged_profile_id, created_at
  ) VALUES (
    v_obligation.owner_id, v_obligation.owner_id,
    CASE WHEN v_obligation.type = 'lent' THEN v_obligation.initiator_account_id ELSE NULL END,
    CASE WHEN v_obligation.type = 'borrowed' THEN v_obligation.initiator_account_id ELSE NULL END,
    v_obligation.amount, 'P2P: ' || v_obligation.description, 'COMPLETED', v_user,
    v_obligation.created_at
  ) RETURNING id INTO v_creator_transaction_id;

  PERFORM set_config('request.jwt.claim.sub', v_user::text, true);

  INSERT INTO public.transactions (
    owner_id, initiator_profile_id, from_account_id, to_account_id,
    amount, description, status, tagged_profile_id, created_at
  ) VALUES (
    v_user, v_user,
    CASE WHEN v_obligation.type = 'lent' THEN NULL ELSE p_receiver_account_id END,
    CASE WHEN v_obligation.type = 'lent' THEN p_receiver_account_id ELSE NULL END,
    v_obligation.amount, 'P2P: ' || v_obligation.description, 'COMPLETED',
    v_obligation.owner_id, v_obligation.created_at
  ) RETURNING id INTO v_receiver_transaction_id;

  UPDATE public.obligations
     SET status = 'ACCEPTED',
         related_transaction_id = v_creator_transaction_id,
         receiver_account_id = p_receiver_account_id
   WHERE id = p_obligation_id;
END;
$$;

CREATE OR REPLACE FUNCTION private.accept_settlement(
  p_settlement_id uuid,
  p_destination_account_id uuid,
  p_receiver_user_id uuid
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $$
DECLARE
  v_receiver_user uuid := private.require_user();
  v_settlement public.settlements%ROWTYPE;
  v_ob public.obligations%ROWTYPE;
  v_emi public.recurring_emis%ROWTYPE;
  v_progress integer;
  v_source_opening_date date;
  v_destination_opening_date date;
  v_occurs_at timestamptz;
BEGIN
  IF p_receiver_user_id IS DISTINCT FROM v_receiver_user THEN
    RAISE EXCEPTION 'Caller cannot act for another user' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_settlement FROM public.settlements
   WHERE id = p_settlement_id AND counterparty_profile_id = v_receiver_user
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Settlement unavailable' USING ERRCODE = '42501';
  END IF;
  PERFORM private.require_account(v_receiver_user, p_destination_account_id);
  IF v_settlement.status = 'COMPLETED'
     AND v_settlement.destination_account_id = p_destination_account_id THEN
    RETURN;
  END IF;
  IF v_settlement.status <> 'PENDING_APPROVAL' THEN
    RAISE EXCEPTION 'Settlement is not pending' USING ERRCODE = '22023';
  END IF;
  PERFORM private.require_amount(v_settlement.amount);

  SELECT * INTO v_ob FROM public.obligations
   WHERE id = v_settlement.obligation_id FOR UPDATE;
  IF NOT FOUND OR v_ob.creditor_profile_id IS DISTINCT FROM v_receiver_user
     OR v_ob.debtor_profile_id IS DISTINCT FROM v_settlement.initiator_id THEN
    RAISE EXCEPTION 'Settlement participants do not match debt'
      USING ERRCODE = '42501';
  END IF;
  IF v_ob.status NOT IN ('ACCEPTED', 'PENDING')
     OR v_settlement.amount > v_ob.amount THEN
    RAISE EXCEPTION 'Settlement exceeds outstanding debt or debt is inactive'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_emi FROM public.recurring_emis
   WHERE related_obligation_id = v_ob.id FOR UPDATE;
  IF FOUND THEN
    v_progress := CASE WHEN v_emi.type = 'lent'
                       THEN COALESCE(v_emi.counterparty_months_paid, 0)
                       ELSE COALESCE(v_emi.owner_months_paid, 0) END;
    IF v_settlement.emi_month_number IS DISTINCT FROM v_progress + 1 THEN
      RAISE EXCEPTION 'EMI month changed before approval' USING ERRCODE = '22023';
    END IF;
  END IF;

  PERFORM set_config('request.jwt.claim.sub', v_settlement.initiator_id::text, true);
  PERFORM private.require_account(v_settlement.initiator_id,
                                  v_settlement.source_account_id);
  SELECT opening_date INTO v_source_opening_date FROM public.accounts
   WHERE id = v_settlement.source_account_id
     AND private.can_access_account(id, v_settlement.initiator_id);
  PERFORM set_config('request.jwt.claim.sub', v_receiver_user::text, true);

  SELECT opening_date INTO v_destination_opening_date FROM public.accounts
   WHERE id = p_destination_account_id
     AND private.can_access_account(id, v_receiver_user);
  IF v_source_opening_date IS NULL OR v_destination_opening_date IS NULL
     OR v_settlement.transaction_date < v_source_opening_date
     OR v_settlement.transaction_date < v_destination_opening_date THEN
    RAISE EXCEPTION 'Settlement date precedes a payment account opening date'
      USING ERRCODE = '22023';
  END IF;

  v_occurs_at := (v_settlement.transaction_date + time '12:00')
    AT TIME ZONE 'Asia/Kolkata';

  PERFORM set_config('request.jwt.claim.sub', v_settlement.initiator_id::text, true);
  INSERT INTO public.transactions
    (owner_id, initiator_profile_id, from_account_id, amount,
     description, status, tagged_profile_id, created_at)
  VALUES (v_settlement.initiator_id, v_settlement.initiator_id,
          v_settlement.source_account_id, v_settlement.amount,
          'Repayment Sent: ' || v_ob.description, 'COMPLETED',
          v_receiver_user, v_occurs_at);
  PERFORM set_config('request.jwt.claim.sub', v_receiver_user::text, true);

  INSERT INTO public.transactions
    (owner_id, initiator_profile_id, to_account_id, amount,
     description, status, tagged_profile_id, created_at)
  VALUES (v_receiver_user, v_receiver_user,
          p_destination_account_id, v_settlement.amount,
          'Repayment Received: ' || v_ob.description, 'COMPLETED',
          v_settlement.initiator_id, v_occurs_at);

  UPDATE public.obligations SET amount = amount - v_settlement.amount,
    status = CASE WHEN amount - v_settlement.amount = 0
                  THEN 'SETTLED' ELSE 'PENDING' END
   WHERE id = v_ob.id;
  UPDATE public.settlements
     SET status = 'COMPLETED', destination_account_id = p_destination_account_id
   WHERE id = p_settlement_id;
  IF FOUND AND v_emi.id IS NOT NULL THEN
    IF v_emi.type = 'lent' THEN
      UPDATE public.recurring_emis
         SET counterparty_months_paid = v_settlement.emi_month_number
       WHERE id = v_emi.id;
    ELSIF v_emi.type = 'borrowed' THEN
      UPDATE public.recurring_emis
         SET owner_months_paid = v_settlement.emi_month_number
       WHERE id = v_emi.id;
    END IF;
  END IF;
END;
$$;

NOTIFY pgrst, 'reload schema';
