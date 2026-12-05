-- Split follow-ups.
-- 1. A split bill can be paid from several accounts. Each paying line is an ordinary
--    single-sided ledger entry (checked posting path), and all lines share one
--    payment group so the split can be edited or voided as a whole.
-- 2. Repayments from split participants (or any debt you are owed) can be recorded
--    in bulk, each line into its own account, through the checked obligation-payment path.
-- 3. A payment group can be voided or corrected as one unit. Corrections go through the
--    existing audit-safe correction, and the replacement lines join the same group.
-- Every multi-line action runs in one database transaction: a failure leaves nothing behind.

CREATE OR REPLACE FUNCTION private.child_request_id(p_parent uuid, p_index integer)
RETURNS uuid LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  -- Deterministic child request ids, so a retry of the same parent request posts the same lines.
  SELECT md5(p_parent::text || ':' || p_index::text)::uuid;
$$;
REVOKE ALL ON FUNCTION private.child_request_id(uuid, integer) FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Payment group lookups and whole-group actions
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.current_payment_group_lines(p_transaction_id uuid)
RETURNS TABLE (group_key uuid, line_id uuid, line_amount numeric, line_description text, line_created_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private, pg_temp AS $$
DECLARE
  v_user uuid := private.require_user();
  v_group uuid;
BEGIN
  SELECT pgl.group_id INTO v_group FROM private.payment_group_lines AS pgl
   WHERE pgl.transaction_id = p_transaction_id AND pgl.owner_id = v_user;
  IF v_group IS NULL THEN RETURN; END IF;
  RETURN QUERY
    SELECT pgl.group_id, t.id, t.amount, t.description, t.created_at
      FROM private.payment_group_lines AS pgl
      JOIN public.transactions AS t ON t.id = pgl.transaction_id
     WHERE pgl.group_id = v_group AND pgl.owner_id = v_user
       AND t.owner_id = v_user AND t.status = 'COMPLETED'
     ORDER BY t.created_at, t.id;
END;
$$;
REVOKE ALL ON FUNCTION private.current_payment_group_lines(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.current_payment_group_lines(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.payment_group_lines(p_transaction_id uuid)
RETURNS TABLE (group_key uuid, line_id uuid, line_amount numeric, line_description text, line_created_at timestamptz)
LANGUAGE sql SECURITY INVOKER SET search_path = pg_catalog, public, private, pg_temp AS $$
  SELECT * FROM private.current_payment_group_lines(p_transaction_id);
$$;
REVOKE ALL ON FUNCTION public.payment_group_lines(uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.payment_group_lines(uuid) TO authenticated;

-- Returns which of the given ledger rows belong to a payment group, so the ledger can show
-- group actions instead of single-line actions.
CREATE OR REPLACE FUNCTION public.grouped_transaction_ids(p_transaction_ids uuid[])
RETURNS SETOF uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private, pg_temp AS $$
DECLARE v_user uuid := private.require_user();
BEGIN
  RETURN QUERY
    SELECT pgl.transaction_id
      FROM private.payment_group_lines AS pgl
      JOIN public.transactions AS t ON t.id = pgl.transaction_id
     WHERE pgl.transaction_id = ANY(COALESCE(p_transaction_ids, ARRAY[]::uuid[]))
       AND pgl.owner_id = v_user AND t.owner_id = v_user AND t.status = 'COMPLETED';
END;
$$;
REVOKE ALL ON FUNCTION public.grouped_transaction_ids(uuid[]) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.grouped_transaction_ids(uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION private.void_payment_group(p_transaction_id uuid, p_reason text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private, pg_temp AS $$
DECLARE
  r record;
  v_count integer := 0;
BEGIN
  FOR r IN SELECT line_id FROM private.current_payment_group_lines(p_transaction_id) LOOP
    PERFORM private.void_ledger_transaction(r.line_id, p_reason);
    v_count := v_count + 1;
  END LOOP;
  IF v_count = 0 THEN
    RAISE EXCEPTION 'This entry is not part of a split' USING ERRCODE = '42501';
  END IF;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION private.void_payment_group(uuid, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.void_payment_group(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.void_payment_group(p_transaction_id uuid, p_reason text)
RETURNS integer LANGUAGE sql SECURITY INVOKER SET search_path = pg_catalog, public, private, pg_temp AS $$
  SELECT private.void_payment_group(p_transaction_id, p_reason);
$$;
REVOKE ALL ON FUNCTION public.void_payment_group(uuid, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.void_payment_group(uuid, text) TO authenticated;

-- p_lines lists every current line of the group as {transaction_id, amount}. Each line is
-- corrected in order; its replacement joins the same group with the new total.
CREATE OR REPLACE FUNCTION private.correct_payment_group(
  p_request_id uuid, p_transaction_id uuid, p_lines jsonb,
  p_description text, p_created_at timestamptz, p_reason text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private, pg_temp AS $$
DECLARE
  v_user uuid := private.require_user();
  v_group uuid;
  v_expected integer;
  v_distinct integer;
  v_line jsonb;
  v_old uuid;
  v_amount numeric(14,2);
  v_total numeric(14,2) := 0;
  v_index integer := 0;
  v_new uuid;
  v_ids jsonb := '[]'::jsonb;
BEGIN
  IF p_request_id IS NULL OR p_created_at IS NULL OR p_description IS NULL OR btrim(p_description) = '' THEN
    RAISE EXCEPTION 'Request ID, description and date are required' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array' OR jsonb_array_length(p_lines) NOT BETWEEN 1 AND 10 THEN
    RAISE EXCEPTION 'Choose between 1 and 10 split lines' USING ERRCODE = '22023';
  END IF;

  SELECT pgl.group_id INTO v_group FROM private.payment_group_lines AS pgl
   WHERE pgl.transaction_id = p_transaction_id AND pgl.owner_id = v_user;
  IF v_group IS NULL THEN
    RAISE EXCEPTION 'This entry is not part of a split' USING ERRCODE = '42501';
  END IF;

  SELECT count(*) INTO v_expected FROM private.current_payment_group_lines(p_transaction_id);
  SELECT count(DISTINCT (value ->> 'transaction_id')) INTO v_distinct FROM jsonb_array_elements(p_lines) AS entries(value);
  IF v_expected <> jsonb_array_length(p_lines) OR v_distinct <> v_expected THEN
    RAISE EXCEPTION 'The split changed. Reopen it and try again' USING ERRCODE = '55000';
  END IF;

  FOR v_line IN SELECT value FROM jsonb_array_elements(p_lines) AS entries(value) LOOP
    v_old := NULLIF(v_line ->> 'transaction_id', '')::uuid;
    v_amount := (v_line ->> 'amount')::numeric(14,2);
    IF v_amount IS NULL OR v_amount <= 0 THEN
      RAISE EXCEPTION 'Each split amount must be greater than zero' USING ERRCODE = '22023';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM private.current_payment_group_lines(p_transaction_id) AS c WHERE c.line_id = v_old) THEN
      RAISE EXCEPTION 'The split changed. Reopen it and try again' USING ERRCODE = '55000';
    END IF;
    v_total := v_total + v_amount;
  END LOOP;

  FOR v_line IN SELECT value FROM jsonb_array_elements(p_lines) AS entries(value) LOOP
    v_index := v_index + 1;
    v_old := (v_line ->> 'transaction_id')::uuid;
    v_amount := (v_line ->> 'amount')::numeric(14,2);
    v_new := private.correct_ledger_transaction(
      private.child_request_id(p_request_id, v_index), v_old, v_amount,
      btrim(p_description), p_created_at, p_reason
    );
    INSERT INTO private.payment_group_lines(group_id, owner_id, transaction_id, total_amount)
    VALUES (v_group, v_user, v_new, v_total)
    ON CONFLICT (transaction_id) DO NOTHING;
    v_ids := v_ids || to_jsonb(v_new::text);
  END LOOP;
  RETURN v_ids;
END;
$$;
REVOKE ALL ON FUNCTION private.correct_payment_group(uuid, uuid, jsonb, text, timestamptz, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.correct_payment_group(uuid, uuid, jsonb, text, timestamptz, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.correct_payment_group(
  p_request_id uuid, p_transaction_id uuid, p_lines jsonb,
  p_description text, p_created_at timestamptz, p_reason text
) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = pg_catalog, public, private, pg_temp AS $$
  SELECT private.correct_payment_group(p_request_id, p_transaction_id, p_lines, p_description, p_created_at, p_reason);
$$;
REVOKE ALL ON FUNCTION public.correct_payment_group(uuid, uuid, jsonb, text, timestamptz, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.correct_payment_group(uuid, uuid, jsonb, text, timestamptz, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- Split bill paid from several accounts
-- ---------------------------------------------------------------------------

-- p_funding: [{account_id, amount}] for two to ten accounts whose amounts add up to p_total_bill.
-- Returns the first posted paying entry, which the split's participant shares refer to.
CREATE OR REPLACE FUNCTION private.process_group_split_funded(
  p_funding jsonb, p_total_bill numeric, p_description text, p_group_id uuid,
  p_splits jsonb, p_transaction_date timestamptz, p_request_id uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private, pg_temp AS $$
DECLARE
  v_owner uuid := private.require_user();
  v_description text := btrim(COALESCE(p_description, ''));
  v_payload jsonb;
  v_existing private.group_split_request_metadata%ROWTYPE;
  v_first uuid;
  v_line jsonb;
  v_index integer := 0;
  v_account uuid;
  v_amount numeric(14,2);
  v_funding_total numeric(14,2) := 0;
  v_seen_accounts uuid[] := ARRAY[]::uuid[];
  v_opening date;
  v_member jsonb;
  v_profile_id uuid;
  v_contact_id uuid;
  v_new_contact_name text;
  v_share_total numeric := 0;
  v_owner_share numeric(12,2);
  v_seen text[] := ARRAY[]::text[];
  v_member_key text;
  v_group_member_count integer;
  v_matching_group_member_count integer;
  v_tx uuid;
BEGIN
  IF p_request_id IS NULL THEN
    RAISE EXCEPTION 'Request ID is required' USING ERRCODE = '22023';
  END IF;
  IF length(v_description) NOT BETWEEN 1 AND 240
     OR jsonb_typeof(p_splits) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_splits) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Enter a description and at least one participant' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(p_funding) IS DISTINCT FROM 'array' OR jsonb_array_length(p_funding) NOT BETWEEN 2 AND 10 THEN
    RAISE EXCEPTION 'Choose between 2 and 10 paying accounts' USING ERRCODE = '22023';
  END IF;
  PERFORM private.require_amount(p_total_bill);

  v_payload := jsonb_build_object(
    'funding', p_funding, 'total_bill', p_total_bill, 'description', v_description,
    'group_id', p_group_id, 'splits', p_splits, 'transaction_date', p_transaction_date
  );
  PERFORM pg_advisory_xact_lock(hashtextextended(v_owner::text || p_request_id::text, 0));
  SELECT * INTO v_existing FROM private.group_split_request_metadata
   WHERE owner_id = v_owner AND request_id = p_request_id;
  IF FOUND THEN
    IF v_existing.request_payload IS DISTINCT FROM v_payload THEN
      RAISE EXCEPTION 'Request ID was already used for different split data' USING ERRCODE = '23505';
    END IF;
    RETURN v_existing.transaction_id;
  END IF;

  IF p_transaction_date IS NULL
     OR p_transaction_date > statement_timestamp() + interval '1 day'
     OR p_transaction_date < statement_timestamp() - interval '5 years' THEN
    RAISE EXCEPTION 'Invalid split expense date' USING ERRCODE = '22023';
  END IF;

  -- Validate every paying line before posting anything.
  FOR v_line IN SELECT value FROM jsonb_array_elements(p_funding) AS entries(value) LOOP
    v_account := NULLIF(v_line ->> 'account_id', '')::uuid;
    v_amount := (v_line ->> 'amount')::numeric(14,2);
    IF v_account IS NULL THEN
      RAISE EXCEPTION 'Each paying line needs an account' USING ERRCODE = '22023';
    END IF;
    PERFORM private.require_amount(v_amount);
    IF v_account = ANY(v_seen_accounts) THEN
      RAISE EXCEPTION 'Each paying account can be used only once' USING ERRCODE = '22023';
    END IF;
    v_seen_accounts := array_append(v_seen_accounts, v_account);
    PERFORM private.require_account(v_owner, v_account);
    SELECT opening_date INTO v_opening FROM public.accounts WHERE id = v_account AND owner_id = v_owner;
    IF (p_transaction_date AT TIME ZONE 'Asia/Kolkata')::date < v_opening THEN
      RAISE EXCEPTION 'Split expense date precedes the account opening date (%)', v_opening
        USING ERRCODE = '22023';
    END IF;
    v_funding_total := v_funding_total + v_amount;
  END LOOP;
  IF v_funding_total <> p_total_bill::numeric(14,2) THEN
    RAISE EXCEPTION 'Paying amounts must add up to the total bill' USING ERRCODE = '22023';
  END IF;

  -- Validate participants exactly as process_group_split does.
  FOR v_member IN SELECT value FROM jsonb_array_elements(p_splits) AS entries(value) LOOP
    v_profile_id := NULLIF(v_member ->> 'profile_id', '')::uuid;
    v_contact_id := NULLIF(v_member ->> 'shadow_contact_id', '')::uuid;
    v_new_contact_name := NULLIF(btrim(v_member ->> 'new_shadow_contact_name'), '');
    IF (v_profile_id IS NOT NULL)::integer + (v_contact_id IS NOT NULL)::integer
       + (v_new_contact_name IS NOT NULL)::integer <> 1 THEN
      RAISE EXCEPTION 'Each split participant must be exactly one user or contact' USING ERRCODE = '22023';
    END IF;
    IF v_profile_id = v_owner THEN
      RAISE EXCEPTION 'You cannot add yourself as a split participant' USING ERRCODE = '22023';
    END IF;
    IF v_new_contact_name IS NOT NULL AND length(v_new_contact_name) > 120 THEN
      RAISE EXCEPTION 'Contact name is too long' USING ERRCODE = '22023';
    END IF;
    v_amount := (v_member ->> 'amount')::numeric(14,2);
    PERFORM private.require_amount(v_amount);
    v_share_total := v_share_total + v_amount;
    v_member_key := CASE WHEN v_profile_id IS NOT NULL THEN 'p:' || v_profile_id::text
      WHEN v_contact_id IS NOT NULL THEN 'c:' || v_contact_id::text
      ELSE 'n:' || lower(v_new_contact_name) END;
    IF v_member_key = ANY(v_seen) THEN
      RAISE EXCEPTION 'A participant can only appear once in a split' USING ERRCODE = '22023';
    END IF;
    v_seen := array_append(v_seen, v_member_key);
    IF v_profile_id IS NOT NULL THEN
      PERFORM private.require_counterparty(v_owner, v_profile_id, NULL);
    ELSIF v_contact_id IS NOT NULL THEN
      PERFORM private.require_counterparty(v_owner, NULL, v_contact_id);
    END IF;
  END LOOP;

  v_owner_share := p_total_bill - v_share_total;
  IF v_owner_share < 0 OR v_owner_share + v_share_total <> p_total_bill THEN
    RAISE EXCEPTION 'Participant shares and your share must equal the total bill' USING ERRCODE = '22023';
  END IF;

  IF p_group_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.split_groups WHERE id = p_group_id AND owner_id = v_owner) THEN
      RAISE EXCEPTION 'Split group is unavailable' USING ERRCODE = '42501';
    END IF;
    SELECT count(*) INTO v_group_member_count FROM public.split_group_members WHERE group_id = p_group_id;
    SELECT count(*) INTO v_matching_group_member_count
      FROM jsonb_array_elements(p_splits) AS entries(value)
     WHERE (NULLIF(value ->> 'profile_id', '') IS NOT NULL AND EXISTS (
              SELECT 1 FROM public.split_group_members m WHERE m.group_id = p_group_id
                AND m.profile_id = (value ->> 'profile_id')::uuid))
        OR (NULLIF(value ->> 'shadow_contact_id', '') IS NOT NULL AND EXISTS (
              SELECT 1 FROM public.split_group_members m WHERE m.group_id = p_group_id
                AND m.shadow_contact_id = (value ->> 'shadow_contact_id')::uuid));
    IF v_group_member_count <> jsonb_array_length(p_splits)
       OR v_matching_group_member_count <> v_group_member_count THEN
      RAISE EXCEPTION 'Participants do not match the selected saved group' USING ERRCODE = '22023';
    END IF;
  END IF;

  -- Post each paying line as an ordinary expense, all linked by one payment group.
  FOR v_line IN SELECT value FROM jsonb_array_elements(p_funding) AS entries(value) LOOP
    v_index := v_index + 1;
    v_tx := private.post_ledger_transaction_checked(
      private.child_request_id(p_request_id, v_index),
      (v_line ->> 'account_id')::uuid, NULL,
      (v_line ->> 'amount')::numeric(14,2), 0, v_description, p_transaction_date,
      NULL, NULL, NULL, NULL
    );
    IF v_first IS NULL THEN v_first := v_tx; END IF;
    INSERT INTO private.payment_group_lines(group_id, owner_id, transaction_id, total_amount)
    VALUES (p_request_id, v_owner, v_tx, p_total_bill::numeric(14,2))
    ON CONFLICT (transaction_id) DO NOTHING;
  END LOOP;

  -- Participant shares point at the first paying entry, as in process_group_split.
  FOR v_member IN SELECT value FROM jsonb_array_elements(p_splits) AS entries(value) LOOP
    v_profile_id := NULLIF(v_member ->> 'profile_id', '')::uuid;
    v_contact_id := NULLIF(v_member ->> 'shadow_contact_id', '')::uuid;
    v_new_contact_name := NULLIF(btrim(v_member ->> 'new_shadow_contact_name'), '');
    v_amount := (v_member ->> 'amount')::numeric;
    IF v_new_contact_name IS NOT NULL THEN
      INSERT INTO public.contacts(owner_id, name) VALUES (v_owner, v_new_contact_name)
      RETURNING id INTO v_contact_id;
    END IF;
    PERFORM private.require_counterparty(v_owner, v_profile_id, v_contact_id);
    INSERT INTO public.obligations (
      owner_id, creditor_profile_id, debtor_profile_id, shadow_contact_id,
      amount, total_amount, description, reason, status, is_emi, related_transaction_id,
      type, created_at, initiator_account_id, is_split_share, total_bill_amount, split_group_id
    ) VALUES (
      v_owner, v_owner, v_profile_id, v_contact_id,
      v_amount, v_amount, v_description, v_description,
      CASE WHEN v_profile_id IS NULL THEN 'ACCEPTED' ELSE 'PENDING_APPROVAL' END,
      false, v_first, 'lent', p_transaction_date, (p_funding -> 0 ->> 'account_id')::uuid,
      true, p_total_bill, p_group_id
    );
  END LOOP;

  INSERT INTO private.group_split_request_metadata(owner_id, request_id, request_payload, transaction_id)
  VALUES (v_owner, p_request_id, v_payload, v_first);
  RETURN v_first;
END;
$$;
REVOKE ALL ON FUNCTION private.process_group_split_funded(jsonb, numeric, text, uuid, jsonb, timestamptz, uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.process_group_split_funded(jsonb, numeric, text, uuid, jsonb, timestamptz, uuid)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.process_group_split_funded(
  p_request_id uuid, p_funding jsonb, p_total_bill numeric, p_description text,
  p_group_id uuid, p_splits jsonb, p_transaction_date timestamptz
) RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path = pg_catalog, public, private, pg_temp AS $$
  SELECT private.process_group_split_funded(
    p_funding, p_total_bill, p_description, p_group_id, p_splits, p_transaction_date, p_request_id
  );
$$;
REVOKE ALL ON FUNCTION public.process_group_split_funded(uuid, jsonb, numeric, text, uuid, jsonb, timestamptz)
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.process_group_split_funded(uuid, jsonb, numeric, text, uuid, jsonb, timestamptz)
  TO authenticated;

-- ---------------------------------------------------------------------------
-- Instant allocation: record repayments from several people in one go
-- ---------------------------------------------------------------------------

-- p_allocations: [{obligation_id, account_id, amount}]. Each line is a repayment received
-- into its own account, applied to an accepted debt you are owed. Lines that fail the
-- checked posting (not yours, not accepted, over the outstanding amount) roll back all lines.
CREATE OR REPLACE FUNCTION private.record_obligation_repayments(
  p_request_id uuid, p_transaction_date timestamptz, p_allocations jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private, pg_temp AS $$
DECLARE
  v_owner uuid := private.require_user();
  v_line jsonb;
  v_index integer := 0;
  v_obligation uuid;
  v_account uuid;
  v_amount numeric(14,2);
  v_ob public.obligations%ROWTYPE;
  v_opening date;
  v_description text;
  v_seen uuid[] := ARRAY[]::uuid[];
  v_tx uuid;
  v_ids jsonb := '[]'::jsonb;
BEGIN
  IF p_request_id IS NULL THEN
    RAISE EXCEPTION 'Request ID is required' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(p_allocations) IS DISTINCT FROM 'array' OR jsonb_array_length(p_allocations) NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION 'Choose between 1 and 50 repayments' USING ERRCODE = '22023';
  END IF;
  IF p_transaction_date IS NULL
     OR p_transaction_date > statement_timestamp() + interval '1 day'
     OR p_transaction_date < statement_timestamp() - interval '5 years' THEN
    RAISE EXCEPTION 'Invalid repayment date' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(v_owner::text || p_request_id::text, 0));

  FOR v_line IN SELECT value FROM jsonb_array_elements(p_allocations) AS entries(value) LOOP
    v_index := v_index + 1;
    v_obligation := NULLIF(v_line ->> 'obligation_id', '')::uuid;
    v_account := NULLIF(v_line ->> 'account_id', '')::uuid;
    v_amount := (v_line ->> 'amount')::numeric(14,2);
    IF v_obligation IS NULL OR v_account IS NULL THEN
      RAISE EXCEPTION 'Each repayment needs a debt and an account' USING ERRCODE = '22023';
    END IF;
    PERFORM private.require_amount(v_amount);
    IF v_obligation = ANY(v_seen) THEN
      RAISE EXCEPTION 'Each debt can be repaid once per request' USING ERRCODE = '22023';
    END IF;
    v_seen := array_append(v_seen, v_obligation);

    SELECT * INTO v_ob FROM public.obligations WHERE id = v_obligation AND owner_id = v_owner;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Debt is unavailable for payment' USING ERRCODE = '42501';
    END IF;
    PERFORM private.require_account(v_owner, v_account);
    SELECT opening_date INTO v_opening FROM public.accounts WHERE id = v_account AND owner_id = v_owner;
    IF (p_transaction_date AT TIME ZONE 'Asia/Kolkata')::date < v_opening THEN
      RAISE EXCEPTION 'Repayment date precedes the account opening date (%)', v_opening
        USING ERRCODE = '22023';
    END IF;

    v_description := 'Repayment received: ' || COALESCE(NULLIF(btrim(v_ob.reason), ''), NULLIF(btrim(v_ob.description), ''), 'Debt');
    v_tx := private.post_ledger_transaction_checked(
      private.child_request_id(p_request_id, v_index),
      NULL, v_account, v_amount, 0, v_description, p_transaction_date,
      NULL, NULL, v_obligation, NULL
    );
    v_ids := v_ids || to_jsonb(v_tx::text);
  END LOOP;
  RETURN v_ids;
END;
$$;
REVOKE ALL ON FUNCTION private.record_obligation_repayments(uuid, timestamptz, jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.record_obligation_repayments(uuid, timestamptz, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.record_obligation_repayments(
  p_request_id uuid, p_transaction_date timestamptz, p_allocations jsonb
) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = pg_catalog, public, private, pg_temp AS $$
  SELECT private.record_obligation_repayments(p_request_id, p_transaction_date, p_allocations);
$$;
REVOKE ALL ON FUNCTION public.record_obligation_repayments(uuid, timestamptz, jsonb) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.record_obligation_repayments(uuid, timestamptz, jsonb) TO authenticated;

NOTIFY pgrst, 'reload schema';
