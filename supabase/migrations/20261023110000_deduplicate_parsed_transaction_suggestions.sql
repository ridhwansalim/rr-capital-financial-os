-- Preserve source records and old ledger request IDs as aliases; show one canonical suggestion.
ALTER TABLE public.parsed_transaction_suggestions
  ADD COLUMN duplicate_of uuid REFERENCES public.parsed_transaction_suggestions(id),
  ADD COLUMN transaction_reference text NOT NULL DEFAULT '' CHECK (length(transaction_reference) <= 64),
  ADD COLUMN message_fingerprint text NOT NULL DEFAULT '' CHECK (message_fingerprint = '' OR message_fingerprint ~ '^[0-9a-f]{64}$'),
  ADD COLUMN sources text[] NOT NULL DEFAULT '{}';
UPDATE public.parsed_transaction_suggestions SET sources = ARRAY[source];
CREATE INDEX parsed_suggestions_canonical_idx ON public.parsed_transaction_suggestions(owner_id, received_at DESC)
  WHERE duplicate_of IS NULL AND status = 'pending';

CREATE FUNCTION private.parsed_suggestions_match(a public.parsed_transaction_suggestions, b public.parsed_transaction_suggestions)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE
  v_seconds double precision := abs(extract(epoch FROM a.received_at - b.received_at));
  v_a text := regexp_replace(lower(a.description), '[^a-z0-9]', '', 'g');
  v_b text := regexp_replace(lower(b.description), '[^a-z0-9]', '', 'g');
  v_named_a boolean; v_named_b boolean; v_identity boolean;
BEGIN
  IF a.owner_id <> b.owner_id OR a.amount <> b.amount OR a.direction <> b.direction THEN RETURN false; END IF;
  IF a.bank <> '' AND b.bank <> '' AND lower(a.bank) <> lower(b.bank) THEN RETURN false; END IF;
  IF a.account_suffix <> '' AND b.account_suffix <> ''
    AND right(a.account_suffix, least(length(a.account_suffix), length(b.account_suffix)))
      <> right(b.account_suffix, least(length(a.account_suffix), length(b.account_suffix))) THEN RETURN false; END IF;
  IF a.transaction_reference <> '' AND b.transaction_reference <> '' THEN
    RETURN a.transaction_reference = b.transaction_reference AND v_seconds <= 604800;
  END IF;
  IF a.message_fingerprint <> '' AND a.message_fingerprint = b.message_fingerprint THEN RETURN v_seconds <= 600; END IF;
  -- A fallback match represents one SMS plus one notification, not two equal-value purchases.
  IF a.sources && b.sources OR v_seconds > 120 THEN RETURN false; END IF;
  v_named_a := v_a NOT IN ('bankcredit', 'cardbankexpense', '');
  v_named_b := v_b NOT IN ('bankcredit', 'cardbankexpense', '');
  IF v_named_a AND v_named_b AND v_a <> v_b THEN RETURN false; END IF;
  v_identity := (a.account_suffix <> '' AND b.account_suffix <> '')
    OR (a.bank <> '' AND b.bank <> '') OR (v_named_a AND v_named_b AND v_a = v_b);
  RETURN v_identity;
END $$;

-- Caller holds the per-owner advisory lock. Terminal decisions and historical aliases survive.
CREATE FUNCTION private.combine_parsed_suggestions(p_first uuid, p_second uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_keep public.parsed_transaction_suggestions; v_drop public.parsed_transaction_suggestions;
BEGIN
  SELECT s.* INTO STRICT v_keep FROM public.parsed_transaction_suggestions s WHERE s.id = p_first FOR UPDATE;
  SELECT s.* INTO STRICT v_drop FROM public.parsed_transaction_suggestions s WHERE s.id = p_second FOR UPDATE;
  IF v_keep.id = v_drop.id THEN RETURN v_keep.id; END IF;
  IF v_keep.owner_id <> v_drop.owner_id OR v_keep.duplicate_of IS NOT NULL OR v_drop.duplicate_of IS NOT NULL THEN
    RAISE EXCEPTION 'Invalid suggestion group' USING ERRCODE = '22023';
  END IF;
  -- Prefer a saved decision, then a dismissed decision; otherwise retain the oldest ID.
  IF (CASE v_drop.status WHEN 'saved' THEN 0 WHEN 'dismissed' THEN 1 ELSE 2 END, v_drop.received_at, v_drop.id)
    < (CASE v_keep.status WHEN 'saved' THEN 0 WHEN 'dismissed' THEN 1 ELSE 2 END, v_keep.received_at, v_keep.id) THEN
    SELECT s.* INTO v_keep FROM public.parsed_transaction_suggestions s WHERE s.id = p_second;
    SELECT s.* INTO v_drop FROM public.parsed_transaction_suggestions s WHERE s.id = p_first;
  END IF;
  UPDATE public.parsed_transaction_suggestions s SET
    sources = (SELECT array_agg(DISTINCT source ORDER BY source) FROM unnest(v_keep.sources || v_drop.sources) source),
    bank = coalesce(nullif(v_keep.bank, ''), v_drop.bank),
    account_suffix = coalesce(nullif(v_keep.account_suffix, ''), v_drop.account_suffix),
    transaction_reference = coalesce(nullif(v_keep.transaction_reference, ''), v_drop.transaction_reference),
    message_fingerprint = coalesce(nullif(v_keep.message_fingerprint, ''), v_drop.message_fingerprint),
    description = CASE WHEN v_keep.description IN ('Bank credit', 'Card / bank expense') THEN v_drop.description ELSE v_keep.description END
    WHERE s.id = v_keep.id;
  UPDATE public.parsed_transaction_suggestions SET duplicate_of = v_keep.id,
    status = v_keep.status, resolved_at = v_keep.resolved_at, transaction_id = v_keep.transaction_id
    WHERE id = v_drop.id OR duplicate_of = v_drop.id;
  RETURN v_keep.id;
END $$;

CREATE FUNCTION private.consolidate_parsed_suggestions(p_owner uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_id uuid; v_item public.parsed_transaction_suggestions; v_matches uuid[];
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('parsed-suggestions:' || p_owner::text, 0));
  FOR v_id IN SELECT id FROM public.parsed_transaction_suggestions
    WHERE owner_id = p_owner AND duplicate_of IS NULL ORDER BY received_at, id LOOP
    SELECT s.* INTO v_item FROM public.parsed_transaction_suggestions s WHERE s.id = v_id;
    IF v_item.duplicate_of IS NOT NULL THEN CONTINUE; END IF;
    SELECT array_agg(s.id ORDER BY s.received_at, s.id) INTO v_matches
      FROM public.parsed_transaction_suggestions s
      WHERE s.owner_id = p_owner AND s.duplicate_of IS NULL AND s.id <> v_item.id
        AND (s.received_at, s.id) < (v_item.received_at, v_item.id)
        AND (private.parsed_suggestions_match(s, v_item) OR EXISTS (
          SELECT 1 FROM public.parsed_transaction_suggestions a
            JOIN public.parsed_transaction_suggestions b ON coalesce(b.duplicate_of, b.id) = v_item.id
            WHERE coalesce(a.duplicate_of, a.id) = s.id
              AND ((a.transaction_reference <> '' AND b.transaction_reference <> '')
                OR (a.message_fingerprint <> '' AND a.message_fingerprint = b.message_fingerprint))
              AND private.parsed_suggestions_match(a, b)
        ));
    -- Multiple plausible counterparts remain separate for explicit user review.
    IF cardinality(v_matches) = 1 THEN PERFORM private.combine_parsed_suggestions(v_matches[1], v_item.id); END IF;
  END LOOP;
END $$;

ALTER FUNCTION public.import_parsed_transaction_suggestions(uuid, jsonb) SET SCHEMA private;
ALTER FUNCTION private.import_parsed_transaction_suggestions(uuid, jsonb) RENAME TO import_parsed_transaction_suggestions_base;
REVOKE ALL ON FUNCTION private.import_parsed_transaction_suggestions_base(uuid, jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.import_parsed_transaction_suggestions(p_owner_id uuid, p_candidates jsonb)
RETURNS SETOF public.parsed_transaction_suggestions LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_item jsonb; v_reference text; v_fingerprint text;
BEGIN
  IF auth.uid() IS NULL OR p_owner_id IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Account mismatch' USING ERRCODE = '42501'; END IF;
  IF jsonb_typeof(p_candidates) IS DISTINCT FROM 'array' OR jsonb_array_length(p_candidates) > 50 THEN
    RAISE EXCEPTION 'Expected at most 50 parsed summaries' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('parsed-suggestions:' || p_owner_id::text, 0));
  PERFORM private.import_parsed_transaction_suggestions_base(p_owner_id, p_candidates);
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_candidates) LOOP
    v_reference := left(regexp_replace(upper(coalesce(v_item->>'transactionReference', '')), '[^A-Z0-9]', '', 'g'), 64);
    v_fingerprint := coalesce(v_item->>'messageFingerprint', '');
    IF v_fingerprint <> '' AND v_fingerprint !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Invalid message fingerprint' USING ERRCODE = '22023'; END IF;
    UPDATE public.parsed_transaction_suggestions s SET
      transaction_reference = CASE WHEN s.transaction_reference = '' THEN v_reference ELSE s.transaction_reference END,
      message_fingerprint = CASE WHEN s.message_fingerprint = '' THEN v_fingerprint ELSE s.message_fingerprint END,
      sources = CASE WHEN cardinality(s.sources) = 0 THEN ARRAY[s.source] ELSE s.sources END
      WHERE s.owner_id = p_owner_id AND s.candidate_key = v_item->>'id'
        AND ((s.transaction_reference = '' AND v_reference <> '') OR (s.message_fingerprint = '' AND v_fingerprint <> '') OR cardinality(s.sources) = 0);
  END LOOP;
  -- Catch up a ledger post that raced an earlier upload, without changing the ledger.
  WITH posted AS (
    SELECT DISTINCT ON (coalesce(s.duplicate_of, s.id)) coalesce(s.duplicate_of, s.id) AS root_id, t.id AS transaction_id
    FROM public.parsed_transaction_suggestions s JOIN public.transactions t
      ON t.owner_id = s.owner_id AND t.client_request_id = s.ledger_request_id
    WHERE s.owner_id = p_owner_id ORDER BY coalesce(s.duplicate_of, s.id), t.created_at, t.id
  )
  UPDATE public.parsed_transaction_suggestions r SET status = 'saved', resolved_at = clock_timestamp(), transaction_id = p.transaction_id
    FROM posted p WHERE r.id = p.root_id AND r.status <> 'saved';
  PERFORM private.consolidate_parsed_suggestions(p_owner_id);
  UPDATE public.parsed_transaction_suggestions a SET status = r.status, resolved_at = r.resolved_at, transaction_id = r.transaction_id
    FROM public.parsed_transaction_suggestions r WHERE a.owner_id = p_owner_id AND a.duplicate_of = r.id
      AND (a.status, a.resolved_at, a.transaction_id) IS DISTINCT FROM (r.status, r.resolved_at, r.transaction_id);
  RETURN QUERY SELECT s.* FROM public.parsed_transaction_suggestions s
    WHERE s.owner_id = p_owner_id AND s.candidate_key IN (SELECT value->>'id' FROM jsonb_array_elements(p_candidates));
END $$;

CREATE OR REPLACE FUNCTION public.dismiss_parsed_transaction_suggestion(p_owner_id uuid, p_candidate_key text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_root uuid;
BEGIN
  IF auth.uid() IS NULL OR p_owner_id IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Account mismatch' USING ERRCODE = '42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('parsed-suggestions:' || p_owner_id::text, 0));
  SELECT coalesce(s.duplicate_of, s.id) INTO v_root FROM public.parsed_transaction_suggestions s
    WHERE s.owner_id = p_owner_id AND s.candidate_key = p_candidate_key;
  UPDATE public.parsed_transaction_suggestions SET status = 'dismissed', resolved_at = clock_timestamp()
    WHERE owner_id = p_owner_id AND (id = v_root OR duplicate_of = v_root) AND status = 'pending';
END $$;

CREATE FUNCTION public.combine_parsed_transaction_suggestions(p_owner_id uuid, p_first_key text, p_second_key text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_first public.parsed_transaction_suggestions; v_second public.parsed_transaction_suggestions;
BEGIN
  IF auth.uid() IS NULL OR p_owner_id IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Account mismatch' USING ERRCODE = '42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('parsed-suggestions:' || p_owner_id::text, 0));
  SELECT r.* INTO v_first FROM public.parsed_transaction_suggestions s
    JOIN public.parsed_transaction_suggestions r ON r.id = coalesce(s.duplicate_of, s.id)
    WHERE s.owner_id = p_owner_id AND s.candidate_key = p_first_key;
  SELECT r.* INTO v_second FROM public.parsed_transaction_suggestions s
    JOIN public.parsed_transaction_suggestions r ON r.id = coalesce(s.duplicate_of, s.id)
    WHERE s.owner_id = p_owner_id AND s.candidate_key = p_second_key;
  IF v_first.id IS NULL OR v_second.id IS NULL OR v_first.owner_id <> p_owner_id OR v_second.owner_id <> p_owner_id THEN
    RAISE EXCEPTION 'Suggestion not found' USING ERRCODE = '22023';
  END IF;
  IF v_first.amount <> v_second.amount OR v_first.direction <> v_second.direction
    OR (v_first.bank <> '' AND v_second.bank <> '' AND lower(v_first.bank) <> lower(v_second.bank))
    OR (v_first.account_suffix <> '' AND v_second.account_suffix <> ''
      AND right(v_first.account_suffix, least(length(v_first.account_suffix), length(v_second.account_suffix)))
        <> right(v_second.account_suffix, least(length(v_first.account_suffix), length(v_second.account_suffix))))
    OR (v_first.transaction_reference <> '' AND v_second.transaction_reference <> '' AND v_first.transaction_reference <> v_second.transaction_reference) THEN
    RAISE EXCEPTION 'These suggestions describe different transactions' USING ERRCODE = '22023';
  END IF;
  PERFORM private.combine_parsed_suggestions(v_first.id, v_second.id);
END $$;

-- Resolve even stale/offline drafts opened before deduplication to the same ledger request.
CREATE FUNCTION private.parsed_suggestion_ledger_request(p_request uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_owner uuid := auth.uid(); v_row public.parsed_transaction_suggestions; v_posted_request uuid;
BEGIN
  SELECT r.* INTO v_row FROM public.parsed_transaction_suggestions s
    JOIN public.parsed_transaction_suggestions r ON r.id = coalesce(s.duplicate_of, s.id)
    WHERE s.owner_id = v_owner AND s.ledger_request_id = p_request;
  IF NOT FOUND THEN RETURN p_request; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('parsed-suggestions:' || v_owner::text, 0));
  SELECT r.* INTO v_row FROM public.parsed_transaction_suggestions s
    JOIN public.parsed_transaction_suggestions r ON r.id = coalesce(s.duplicate_of, s.id)
    WHERE s.owner_id = v_owner AND s.ledger_request_id = p_request;
  IF v_row.status = 'dismissed' THEN RAISE EXCEPTION 'This suggestion was dismissed. Review Notifications before posting.' USING ERRCODE = '23514'; END IF;
  IF v_row.transaction_id IS NOT NULL THEN
    SELECT t.client_request_id INTO v_posted_request FROM public.transactions t WHERE t.owner_id = v_owner AND t.id = v_row.transaction_id;
    IF v_posted_request IS NOT NULL THEN RETURN v_posted_request; END IF;
  END IF;
  RETURN v_row.ledger_request_id;
END $$;
CREATE OR REPLACE FUNCTION public.post_ledger_transaction(
  p_request_id uuid, p_from_account_id uuid, p_to_account_id uuid,
  p_amount numeric, p_fee_amount numeric, p_description text,
  p_created_at timestamptz, p_tagged_profile_id uuid DEFAULT NULL,
  p_contact_id uuid DEFAULT NULL, p_obligation_id uuid DEFAULT NULL,
  p_new_contact_name text DEFAULT NULL
) RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path = pg_catalog, public, private, pg_temp AS $$
  SELECT private.post_ledger_transaction_checked(
    private.parsed_suggestion_ledger_request(p_request_id), p_from_account_id, p_to_account_id, p_amount,
    p_fee_amount, p_description, p_created_at, p_tagged_profile_id,
    p_contact_id, p_obligation_id, p_new_contact_name
  );
$$;

CREATE OR REPLACE FUNCTION private.resolve_parsed_transaction_suggestion()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_root uuid;
BEGIN
  SELECT coalesce(s.duplicate_of, s.id) INTO v_root FROM public.parsed_transaction_suggestions s
    WHERE s.owner_id = NEW.owner_id AND s.ledger_request_id = NEW.client_request_id;
  UPDATE public.parsed_transaction_suggestions SET status = 'saved', resolved_at = clock_timestamp(), transaction_id = NEW.id
    WHERE owner_id = NEW.owner_id AND (id = v_root OR duplicate_of = v_root) AND status <> 'saved';
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION private.parsed_suggestions_match(public.parsed_transaction_suggestions, public.parsed_transaction_suggestions) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.combine_parsed_suggestions(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.consolidate_parsed_suggestions(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.parsed_suggestion_ledger_request(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.import_parsed_transaction_suggestions(uuid, jsonb) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.combine_parsed_transaction_suggestions(uuid, text, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.parsed_suggestion_ledger_request(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.import_parsed_transaction_suggestions(uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.combine_parsed_transaction_suggestions(uuid, text, text) TO authenticated;

-- Consolidate only confident existing matches; preserve every original source row as an alias.
DO $$ DECLARE v_owner uuid; BEGIN
  FOR v_owner IN SELECT DISTINCT owner_id FROM public.parsed_transaction_suggestions LOOP
    PERFORM private.consolidate_parsed_suggestions(v_owner);
  END LOOP;
END $$;
NOTIFY pgrst, 'reload schema';
