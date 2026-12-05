-- P2P debts can be funded from several accounts at once. Each paying account becomes its
-- own ledger line (and obligation) through the existing single-account posting path, so the
-- per-account balances, opening-date checks and debt tracking stay the same as one-account debts.
-- The whole request is atomic: either every line posts or none does.

CREATE OR REPLACE FUNCTION private.process_p2p_transaction_funded(
  p_request_id uuid,
  p_counterparty_profile_id uuid,
  p_shadow_contact_id uuid,
  p_new_shadow_contact_name text,
  p_type text,
  p_description text,
  p_transaction_date timestamptz,
  p_total_amount numeric,
  p_funding jsonb
) RETURNS uuid[] LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp AS $$
DECLARE
  v_owner uuid := private.require_user();
  v_name text := NULLIF(btrim(p_new_shadow_contact_name), '');
  v_first_child uuid := private.child_request_id(p_request_id, 0);
  v_contact uuid := p_shadow_contact_id;
  v_existing_contact uuid;
  v_line record;
  v_index integer := 0;
  v_ids uuid[] := '{}';
  v_count integer;
  v_distinct integer;
  v_sum numeric;
BEGIN
  IF jsonb_typeof(p_funding) IS DISTINCT FROM 'array' OR jsonb_array_length(p_funding) < 2 THEN
    RAISE EXCEPTION 'Add at least two accounts to split the debt' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_funding) > 10 THEN
    RAISE EXCEPTION 'A debt can be split across at most 10 accounts' USING ERRCODE = '22023';
  END IF;

  SELECT count(*), count(DISTINCT line->>'account_id'), COALESCE(sum((line->>'amount')::numeric), 0)
    INTO v_count, v_distinct, v_sum
    FROM jsonb_array_elements(p_funding) AS line;
  IF v_distinct <> v_count THEN
    RAISE EXCEPTION 'Choose a different account on each line' USING ERRCODE = '22023';
  END IF;
  IF v_sum <> p_total_amount THEN
    RAISE EXCEPTION 'The paying accounts must add up to the debt amount' USING ERRCODE = '22023';
  END IF;

  -- A retry of the same request reuses the contact it created the first time instead of making another.
  SELECT created_shadow_contact_id, requested_shadow_contact_id
    INTO v_existing_contact, v_contact
    FROM private.p2p_request_metadata
   WHERE owner_id = v_owner AND request_id = v_first_child;
  IF FOUND THEN
    v_contact := COALESCE(v_existing_contact, v_contact);
  ELSIF v_name IS NOT NULL AND v_contact IS NULL THEN
    INSERT INTO public.contacts(owner_id, name) VALUES (v_owner, v_name) RETURNING id INTO v_contact;
  END IF;

  FOR v_line IN
    SELECT (line->>'account_id')::uuid AS account_id, (line->>'amount')::numeric AS amount
      FROM jsonb_array_elements(p_funding) AS line
  LOOP
    v_ids := v_ids || private.process_p2p_transaction_checked(
      private.child_request_id(p_request_id, v_index), v_owner,
      p_counterparty_profile_id, v_contact,
      v_line.account_id, v_line.amount, p_description, false, p_type,
      p_transaction_date, NULL
    );
    v_index := v_index + 1;
  END LOOP;
  RETURN v_ids;
END $$;
REVOKE ALL ON FUNCTION private.process_p2p_transaction_funded(
  uuid,uuid,uuid,text,text,text,timestamptz,numeric,jsonb
) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.process_p2p_transaction_funded(
  uuid,uuid,uuid,text,text,text,timestamptz,numeric,jsonb
) TO authenticated;

CREATE OR REPLACE FUNCTION public.process_p2p_transaction_funded(
  p_request_id uuid,
  p_counterparty_profile_id uuid,
  p_shadow_contact_id uuid,
  p_new_shadow_contact_name text,
  p_type text,
  p_description text,
  p_transaction_date timestamptz,
  p_total_amount numeric,
  p_funding jsonb
) RETURNS uuid[] LANGUAGE sql SECURITY INVOKER
SET search_path = pg_catalog, public, private, pg_temp AS $$
  SELECT private.process_p2p_transaction_funded(
    p_request_id, p_counterparty_profile_id, p_shadow_contact_id, p_new_shadow_contact_name,
    p_type, p_description, p_transaction_date, p_total_amount, p_funding
  );
$$;
REVOKE ALL ON FUNCTION public.process_p2p_transaction_funded(
  uuid,uuid,uuid,text,text,text,timestamptz,numeric,jsonb
) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.process_p2p_transaction_funded(
  uuid,uuid,uuid,text,text,text,timestamptz,numeric,jsonb
) TO authenticated;
