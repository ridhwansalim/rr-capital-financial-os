-- Mistakes in split bills and repayments.
-- A participant split is linked to its bill by obligations.related_transaction_id, so the
-- ordinary ledger void and correction refuse it. These functions undo a split as a whole,
-- undo a single repayment, and reopen a split pre-filled so it can be entered again.
-- Every change is recorded in private.transaction_corrections; nothing is deleted from history.

-- What each ledger row is, so the ledger shows the right actions.
CREATE OR REPLACE FUNCTION private.ledger_entry_kinds(p_transaction_ids uuid[])
RETURNS TABLE (entry_id uuid, is_grouped boolean, has_participants boolean,
               repayment_count integer, is_repayment boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private, pg_temp AS $$
DECLARE v_user uuid := private.require_user();
BEGIN
  RETURN QUERY
  WITH ids AS (
    SELECT DISTINCT t.id AS tx_id
      FROM public.transactions AS t
     WHERE t.id = ANY(COALESCE(p_transaction_ids, ARRAY[]::uuid[]))
       AND t.owner_id = v_user AND t.status = 'COMPLETED'
  ),
  grp AS (
    SELECT i.tx_id AS entry, pgl.group_id AS group_key
      FROM ids AS i
      LEFT JOIN private.payment_group_lines AS pgl ON pgl.transaction_id = i.tx_id AND pgl.owner_id = v_user
  ),
  members AS (
    SELECT g.entry, pgl2.transaction_id AS member_tx
      FROM grp AS g
      JOIN private.payment_group_lines AS pgl2 ON pgl2.group_id = g.group_key AND pgl2.owner_id = v_user
     WHERE g.group_key IS NOT NULL
    UNION
    SELECT g.entry, g.entry FROM grp AS g
  ),
  shares AS (
    SELECT m.entry, o.id AS share_id
      FROM members AS m
      JOIN public.obligations AS o
        ON o.related_transaction_id = m.member_tx AND o.owner_id = v_user AND o.is_split_share
  )
  SELECT i.tx_id,
         EXISTS (SELECT 1 FROM grp AS g WHERE g.entry = i.tx_id AND g.group_key IS NOT NULL),
         EXISTS (SELECT 1 FROM shares AS s WHERE s.entry = i.tx_id),
         (SELECT count(op.transaction_id)::integer FROM shares AS s
            JOIN public.obligation_payments AS op ON op.obligation_id = s.share_id
           WHERE s.entry = i.tx_id),
         EXISTS (SELECT 1 FROM public.obligation_payments AS op WHERE op.transaction_id = i.tx_id)
    FROM ids AS i;
END;
$$;
REVOKE ALL ON FUNCTION private.ledger_entry_kinds(uuid[]) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.ledger_entry_kinds(uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.ledger_entry_kinds(p_transaction_ids uuid[])
RETURNS TABLE (entry_id uuid, is_grouped boolean, has_participants boolean,
               repayment_count integer, is_repayment boolean)
LANGUAGE sql SECURITY INVOKER SET search_path = pg_catalog, public, private, pg_temp AS $$
  SELECT * FROM private.ledger_entry_kinds(p_transaction_ids);
$$;
REVOKE ALL ON FUNCTION public.ledger_entry_kinds(uuid[]) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.ledger_entry_kinds(uuid[]) TO authenticated;

-- Cancels a whole split bill: every paying line and every participant share.
-- A split with recorded repayments is refused unless p_include_repayments is true, in which
-- case those repayments are voided too (they must be re-recorded afterwards).
CREATE OR REPLACE FUNCTION private.apply_void_split(p_owner uuid, p_transaction_id uuid, p_reason text, p_include_repayments boolean)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private, pg_temp AS $$
DECLARE
  v_user uuid := p_owner;
  v_group uuid;
  v_tx_ids uuid[];
  v_share_ids uuid[];
  v_payment_ids uuid[];
  v_id uuid;
  v_count integer := 0;
BEGIN
  IF length(btrim(COALESCE(p_reason, ''))) NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'A reason of 1 to 200 characters is required' USING ERRCODE = '22023';
  END IF;

  SELECT pgl.group_id INTO v_group FROM private.payment_group_lines AS pgl
   WHERE pgl.transaction_id = p_transaction_id AND pgl.owner_id = v_user;
  IF v_group IS NOT NULL THEN
    SELECT COALESCE(array_agg(c.line_id), ARRAY[]::uuid[]) INTO v_tx_ids
      FROM private.current_payment_group_lines(p_transaction_id) AS c;
  ELSE
    v_tx_ids := ARRAY[p_transaction_id];
  END IF;
  v_tx_ids := ARRAY(SELECT t.id FROM public.transactions AS t
                     WHERE t.id = ANY(v_tx_ids) AND t.owner_id = v_user AND t.status = 'COMPLETED');

  SELECT COALESCE(array_agg(o.id), ARRAY[]::uuid[]) INTO v_share_ids
    FROM public.obligations AS o
   WHERE o.owner_id = v_user AND o.is_split_share AND o.related_transaction_id = ANY(v_tx_ids);
  IF cardinality(v_tx_ids) = 0 OR (v_group IS NULL AND cardinality(v_share_ids) = 0) THEN
    RAISE EXCEPTION 'This entry is not a split bill' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(array_agg(op.transaction_id), ARRAY[]::uuid[]) INTO v_payment_ids
    FROM public.obligation_payments AS op WHERE op.obligation_id = ANY(v_share_ids);
  IF cardinality(v_payment_ids) > 0 AND NOT p_include_repayments THEN
    RAISE EXCEPTION 'This split has % repayment(s). Undo them as well to void the split.', cardinality(v_payment_ids)
      USING ERRCODE = '55000';
  END IF;
  IF EXISTS (SELECT 1 FROM public.settlements AS s
              WHERE s.obligation_id = ANY(v_share_ids) AND s.status = 'PENDING_APPROVAL') THEN
    RAISE EXCEPTION 'A repayment request for this split is waiting for approval. Decline it first.'
      USING ERRCODE = '55000';
  END IF;

  FOR v_id IN SELECT DISTINCT x FROM unnest(v_payment_ids || v_tx_ids) AS x LOOP
    UPDATE public.transactions SET status = 'VOIDED'
     WHERE id = v_id AND owner_id = v_user AND status = 'COMPLETED';
    IF FOUND THEN
      INSERT INTO private.transaction_corrections(owner_id, original_transaction_id, action, reason)
        VALUES (v_user, v_id, 'VOID', btrim(p_reason));
      v_count := v_count + 1;
    END IF;
  END LOOP;

  UPDATE public.obligations SET status = 'CANCELED'
   WHERE owner_id = v_user AND id = ANY(v_share_ids);
  RETURN v_count;
END;
$$;
-- Called only from other SECURITY DEFINER functions, which pass a checked owner.
REVOKE ALL ON FUNCTION private.apply_void_split(uuid, uuid, text, boolean) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION private.void_split_bill(p_transaction_id uuid, p_reason text, p_include_repayments boolean)
RETURNS integer LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, private, pg_temp AS $$
  SELECT private.apply_void_split(private.require_user(), p_transaction_id, p_reason, p_include_repayments);
$$;
REVOKE ALL ON FUNCTION private.void_split_bill(uuid, text, boolean) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.void_split_bill(uuid, text, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.void_split_bill(p_transaction_id uuid, p_reason text, p_include_repayments boolean)
RETURNS integer LANGUAGE sql SECURITY INVOKER SET search_path = pg_catalog, public, private, pg_temp AS $$
  SELECT private.void_split_bill(p_transaction_id, p_reason, p_include_repayments);
$$;
REVOKE ALL ON FUNCTION public.void_split_bill(uuid, text, boolean) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.void_split_bill(uuid, text, boolean) TO authenticated;

-- Reverses one repayment: the share regains the amount repaid, and the repayment entry is voided.
CREATE OR REPLACE FUNCTION private.apply_undo_repayment(p_owner uuid, p_transaction_id uuid, p_reason text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private, pg_temp AS $$
DECLARE
  v_user uuid := p_owner;
  v_count integer;
BEGIN
  IF length(btrim(COALESCE(p_reason, ''))) NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'A reason of 1 to 200 characters is required' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.obligation_payments AS op
      JOIN public.obligations AS o ON o.id = op.obligation_id
     WHERE op.transaction_id = p_transaction_id AND o.owner_id = v_user
  ) THEN
    RAISE EXCEPTION 'This entry is not a repayment' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM public.settlements AS s
              JOIN public.obligation_payments AS op ON op.obligation_id = s.obligation_id
             WHERE op.transaction_id = p_transaction_id AND s.status = 'PENDING_APPROVAL') THEN
    RAISE EXCEPTION 'A repayment request for this debt is waiting for approval. Decline it first.'
      USING ERRCODE = '55000';
  END IF;

  UPDATE public.obligations AS o
     SET amount = o.amount + op.amount,
         status = CASE WHEN o.status = 'SETTLED' THEN 'ACCEPTED' ELSE o.status END
    FROM public.obligation_payments AS op
   WHERE op.transaction_id = p_transaction_id AND op.obligation_id = o.id AND o.owner_id = v_user;
  DELETE FROM public.obligation_payments WHERE transaction_id = p_transaction_id;
  UPDATE public.transactions SET status = 'VOIDED'
   WHERE id = p_transaction_id AND owner_id = v_user AND status = 'COMPLETED';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count = 0 THEN
    RAISE EXCEPTION 'This repayment is unavailable' USING ERRCODE = '42501';
  END IF;
  INSERT INTO private.transaction_corrections(owner_id, original_transaction_id, action, reason)
    VALUES (v_user, p_transaction_id, 'VOID', btrim(p_reason));
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION private.apply_undo_repayment(uuid, uuid, text) FROM PUBLIC, anon, authenticated, service_role;

-- A repayment to a registered person changes their debt, so it needs their approval (see split_change_approvals).
CREATE OR REPLACE FUNCTION private.undo_repayment(p_transaction_id uuid, p_reason text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private, pg_temp AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.obligation_payments AS op JOIN public.obligations AS o ON o.id = op.obligation_id
     WHERE op.transaction_id = p_transaction_id AND o.debtor_profile_id IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'This repayment belongs to a registered person. Send an undo request instead' USING ERRCODE = '55000';
  END IF;
  RETURN private.apply_undo_repayment(private.require_user(), p_transaction_id, p_reason);
END;
$$;
REVOKE ALL ON FUNCTION private.undo_repayment(uuid, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.undo_repayment(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.undo_repayment(p_transaction_id uuid, p_reason text)
RETURNS integer LANGUAGE sql SECURITY INVOKER SET search_path = pg_catalog, public, private, pg_temp AS $$
  SELECT private.undo_repayment(p_transaction_id, p_reason);
$$;
REVOKE ALL ON FUNCTION public.undo_repayment(uuid, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.undo_repayment(uuid, text) TO authenticated;

-- The details needed to enter a split again: description, date, total, paying accounts and
-- each participant's share. Read this before void_split_bill so nothing is lost.
CREATE OR REPLACE FUNCTION private.split_prefill(p_transaction_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private, pg_temp AS $$
DECLARE
  v_user uuid := private.require_user();
  v_group uuid;
  v_tx_ids uuid[];
  v_description text;
  v_created timestamptz;
  v_account uuid;
  v_funding jsonb := NULL;
  v_total numeric;
  v_participants jsonb;
BEGIN
  SELECT pgl.group_id INTO v_group FROM private.payment_group_lines AS pgl
   WHERE pgl.transaction_id = p_transaction_id AND pgl.owner_id = v_user;
  IF v_group IS NOT NULL THEN
    SELECT COALESCE(array_agg(c.line_id ORDER BY c.line_created_at, c.line_id), ARRAY[]::uuid[]) INTO v_tx_ids
      FROM private.current_payment_group_lines(p_transaction_id) AS c;
    SELECT jsonb_agg(jsonb_build_object('accountId', t.from_account_id, 'amount', t.amount) ORDER BY t.created_at, t.id)
      INTO v_funding FROM public.transactions AS t WHERE t.id = ANY(v_tx_ids);
  ELSE
    v_tx_ids := ARRAY[p_transaction_id];
  END IF;

  SELECT t.description, t.created_at, t.from_account_id INTO v_description, v_created, v_account
    FROM public.transactions AS t
   WHERE t.id = v_tx_ids[1] AND t.owner_id = v_user AND t.status = 'COMPLETED';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This entry is unavailable' USING ERRCODE = '42501';
  END IF;

  SELECT jsonb_agg(jsonb_build_object(
           'kind', CASE WHEN o.shadow_contact_id IS NOT NULL THEN 'contact' ELSE 'profile' END,
           'id', COALESCE(o.shadow_contact_id, o.debtor_profile_id),
           'name', COALESCE(c.name, p.full_name, p.username, 'Registered user'),
           'amount', o.total_amount)
         ORDER BY o.created_at, o.id),
         max(o.total_bill_amount)
    INTO v_participants, v_total
    FROM public.obligations AS o
    LEFT JOIN public.contacts AS c ON c.id = o.shadow_contact_id
    LEFT JOIN public.profiles AS p ON p.id = o.debtor_profile_id
   WHERE o.owner_id = v_user AND o.is_split_share AND o.related_transaction_id = ANY(v_tx_ids);
  IF v_participants IS NULL THEN
    RAISE EXCEPTION 'This entry is not a split bill with participants' USING ERRCODE = '42501';
  END IF;

  RETURN jsonb_build_object(
    'description', v_description,
    'occurred_at', v_created,
    'total', v_total,
    'accountId', v_account,
    'funding', v_funding,
    'participants', v_participants
  );
END;
$$;
REVOKE ALL ON FUNCTION private.split_prefill(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.split_prefill(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.split_prefill(p_transaction_id uuid)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = pg_catalog, public, private, pg_temp AS $$
  SELECT private.split_prefill(p_transaction_id);
$$;
REVOKE ALL ON FUNCTION public.split_prefill(uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.split_prefill(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
