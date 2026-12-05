-- A split bill with registered participants changes only after each of them approves.
-- The owner sends a change request with a reason. Every registered participant who has a
-- share in the split sees it and accepts or declines. Only when all have accepted is the
-- change applied, in one database transaction. Any decline ends the request and the split
-- stays as it was. Contacts (not registered) do not approve.

CREATE TABLE IF NOT EXISTS public.split_change_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  initiator_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  client_request_id uuid NOT NULL,
  anchor_transaction_id uuid NOT NULL REFERENCES public.transactions(id),
  kind text NOT NULL CHECK (kind IN ('VOID', 'EDIT', 'UNDO_REPAYMENT')),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 200),
  include_repayments boolean NOT NULL DEFAULT false,
  proposed jsonb,
  reopened_at timestamptz,
  status text NOT NULL DEFAULT 'PENDING_APPROVAL'
    CHECK (status IN ('PENDING_APPROVAL', 'COMPLETED', 'DECLINED', 'CANCELLED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  UNIQUE (initiator_id, client_request_id)
);

CREATE TABLE IF NOT EXISTS public.split_change_approvals (
  request_id uuid NOT NULL REFERENCES public.split_change_requests(id) ON DELETE CASCADE,
  participant_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACCEPTED', 'DECLINED')),
  decided_at timestamptz,
  PRIMARY KEY (request_id, participant_id)
);

CREATE INDEX IF NOT EXISTS split_change_requests_anchor_idx
  ON public.split_change_requests (initiator_id, anchor_transaction_id, status);
CREATE INDEX IF NOT EXISTS split_change_approvals_participant_idx
  ON public.split_change_approvals (participant_id, status);

ALTER TABLE public.split_change_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.split_change_approvals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.split_change_requests, public.split_change_approvals FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.split_change_requests, public.split_change_approvals TO authenticated;

CREATE POLICY split_change_requests_visible ON public.split_change_requests FOR SELECT TO authenticated
  USING (initiator_id = (SELECT auth.uid()) OR EXISTS (
    SELECT 1 FROM public.split_change_approvals a
     WHERE a.request_id = split_change_requests.id AND a.participant_id = (SELECT auth.uid())));
CREATE POLICY split_change_approvals_visible ON public.split_change_approvals FOR SELECT TO authenticated
  USING (participant_id = (SELECT auth.uid()) OR EXISTS (
    SELECT 1 FROM public.split_change_requests r
     WHERE r.id = split_change_approvals.request_id AND r.initiator_id = (SELECT auth.uid())));

-- Owner-facing entry point. Returns {id, status}. With no registered participant the change
-- applies at once; otherwise it waits for approval.
CREATE OR REPLACE FUNCTION private.request_split_change(
  p_request_id uuid, p_transaction_id uuid, p_kind text, p_reason text,
  p_include_repayments boolean, p_proposed jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private, pg_temp AS $$
DECLARE
  v_user uuid := private.require_user();
  v_existing public.split_change_requests%ROWTYPE;
  v_group uuid;
  v_tx_ids uuid[];
  v_registered uuid[];
  v_share_ids uuid[];
  v_id uuid;
  v_status text;
BEGIN
  IF p_request_id IS NULL THEN
    RAISE EXCEPTION 'Request ID is required' USING ERRCODE = '22023';
  END IF;
  IF p_kind NOT IN ('VOID', 'EDIT') OR length(btrim(COALESCE(p_reason, ''))) NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'Choose a change type and enter a reason of up to 200 characters' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_existing FROM public.split_change_requests
   WHERE initiator_id = v_user AND client_request_id = p_request_id;
  IF FOUND THEN
    RETURN jsonb_build_object('id', v_existing.id, 'status', v_existing.status);
  END IF;

  SELECT pgl.group_id INTO v_group FROM private.payment_group_lines AS pgl
   WHERE pgl.transaction_id = p_transaction_id AND pgl.owner_id = v_user;
  IF v_group IS NOT NULL THEN
    SELECT COALESCE(array_agg(c.line_id), ARRAY[]::uuid[]) INTO v_tx_ids
      FROM private.current_payment_group_lines(p_transaction_id) AS c;
  ELSE
    v_tx_ids := ARRAY[p_transaction_id];
  END IF;

  SELECT COALESCE(array_agg(o.id), ARRAY[]::uuid[]) INTO v_share_ids
    FROM public.obligations AS o
   WHERE o.owner_id = v_user AND o.is_split_share AND o.related_transaction_id = ANY(v_tx_ids)
     AND o.status NOT IN ('CANCELED', 'SETTLED');
  IF cardinality(v_share_ids) = 0 THEN
    RAISE EXCEPTION 'This entry is not an open split bill' USING ERRCODE = '42501';
  END IF;
  IF NOT p_include_repayments AND EXISTS (
    SELECT 1 FROM public.obligation_payments AS op WHERE op.obligation_id = ANY(v_share_ids)
  ) THEN
    RAISE EXCEPTION 'This split has repayments. Include undoing them to continue.' USING ERRCODE = '55000';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.split_change_requests AS r
     WHERE r.initiator_id = v_user AND r.status = 'PENDING_APPROVAL'
       AND r.anchor_transaction_id = ANY(v_tx_ids)
  ) THEN
    RAISE EXCEPTION 'A change to this split is already waiting for approval' USING ERRCODE = '55000';
  END IF;

  SELECT COALESCE(array_agg(DISTINCT o.debtor_profile_id), ARRAY[]::uuid[]) INTO v_registered
    FROM public.obligations AS o
   WHERE o.id = ANY(v_share_ids) AND o.debtor_profile_id IS NOT NULL;

  IF cardinality(v_registered) = 0 THEN
    PERFORM private.apply_void_split(v_user, p_transaction_id, p_reason, p_include_repayments);
    v_status := 'COMPLETED';
  ELSE
    v_status := 'PENDING_APPROVAL';
  END IF;

  INSERT INTO public.split_change_requests(
    initiator_id, client_request_id, anchor_transaction_id, kind, reason,
    include_repayments, proposed, status, decided_at
  ) VALUES (
    v_user, p_request_id, p_transaction_id, p_kind, btrim(p_reason),
    p_include_repayments, p_proposed, v_status,
    CASE WHEN v_status = 'COMPLETED' THEN now() ELSE NULL END
  ) RETURNING id INTO v_id;

  IF v_status = 'PENDING_APPROVAL' THEN
    INSERT INTO public.split_change_approvals(request_id, participant_id)
    SELECT v_id, participant FROM unnest(v_registered) AS participant;
  END IF;
  RETURN jsonb_build_object('id', v_id, 'status', v_status);
END;
$$;
REVOKE ALL ON FUNCTION private.request_split_change(uuid, uuid, text, text, boolean, jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.request_split_change(uuid, uuid, text, text, boolean, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.request_split_change(
  p_request_id uuid, p_transaction_id uuid, p_kind text, p_reason text,
  p_include_repayments boolean, p_proposed jsonb
) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = pg_catalog, public, private, pg_temp AS $$
  SELECT private.request_split_change(p_request_id, p_transaction_id, p_kind, p_reason, p_include_repayments, p_proposed);
$$;
REVOKE ALL ON FUNCTION public.request_split_change(uuid, uuid, text, text, boolean, jsonb) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.request_split_change(uuid, uuid, text, text, boolean, jsonb) TO authenticated;

-- A registered participant accepts or declines. The last acceptance applies the change.
CREATE OR REPLACE FUNCTION private.decide_split_change(p_request_id uuid, p_accept boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private, pg_temp AS $$
DECLARE
  v_user uuid := private.require_user();
  r public.split_change_requests%ROWTYPE;
  a public.split_change_approvals%ROWTYPE;
  v_open integer;
BEGIN
  SELECT * INTO r FROM public.split_change_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This change request is unavailable' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO a FROM public.split_change_approvals
   WHERE request_id = p_request_id AND participant_id = v_user FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This change request is unavailable' USING ERRCODE = '42501';
  END IF;
  IF r.status <> 'PENDING_APPROVAL' OR a.status <> 'PENDING' THEN
    RAISE EXCEPTION 'This change request has already been answered' USING ERRCODE = '55000';
  END IF;

  IF NOT p_accept THEN
    UPDATE public.split_change_approvals SET status = 'DECLINED', decided_at = now()
     WHERE request_id = p_request_id AND participant_id = v_user;
    UPDATE public.split_change_requests SET status = 'DECLINED', decided_at = now() WHERE id = p_request_id;
    RETURN jsonb_build_object('status', 'DECLINED');
  END IF;

  UPDATE public.split_change_approvals SET status = 'ACCEPTED', decided_at = now()
   WHERE request_id = p_request_id AND participant_id = v_user;
  SELECT count(*) INTO v_open FROM public.split_change_approvals
   WHERE request_id = p_request_id AND status <> 'ACCEPTED';
  IF v_open > 0 THEN
    RETURN jsonb_build_object('status', 'PENDING_APPROVAL');
  END IF;

  IF r.kind = 'UNDO_REPAYMENT' THEN
    PERFORM private.apply_undo_repayment(r.initiator_id, r.anchor_transaction_id, r.reason);
  ELSE
    PERFORM private.apply_void_split(r.initiator_id, r.anchor_transaction_id, r.reason, r.include_repayments);
  END IF;
  UPDATE public.split_change_requests SET status = 'COMPLETED', decided_at = now() WHERE id = p_request_id;
  RETURN jsonb_build_object('status', 'COMPLETED');
END;
$$;
REVOKE ALL ON FUNCTION private.decide_split_change(uuid, boolean) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.decide_split_change(uuid, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.decide_split_change(p_request_id uuid, p_accept boolean)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = pg_catalog, public, private, pg_temp AS $$
  SELECT private.decide_split_change(p_request_id, p_accept);
$$;
REVOKE ALL ON FUNCTION public.decide_split_change(uuid, boolean) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.decide_split_change(uuid, boolean) TO authenticated;

-- Undo one repayment. Direct when the person is not registered; otherwise it waits for their approval.
CREATE OR REPLACE FUNCTION private.request_repayment_undo(p_request_id uuid, p_transaction_id uuid, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private, pg_temp AS $$
DECLARE
  v_user uuid := private.require_user();
  v_existing public.split_change_requests%ROWTYPE;
  v_debtor uuid;
  v_id uuid;
  v_status text;
BEGIN
  IF p_request_id IS NULL OR length(btrim(COALESCE(p_reason, ''))) NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'Enter a reason of up to 200 characters' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_existing FROM public.split_change_requests
   WHERE initiator_id = v_user AND client_request_id = p_request_id;
  IF FOUND THEN
    RETURN jsonb_build_object('id', v_existing.id, 'status', v_existing.status);
  END IF;

  SELECT o.debtor_profile_id INTO v_debtor
    FROM public.obligation_payments AS op
    JOIN public.obligations AS o ON o.id = op.obligation_id
   WHERE op.transaction_id = p_transaction_id AND o.owner_id = v_user
   LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This entry is not a repayment' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.split_change_requests AS r
     WHERE r.initiator_id = v_user AND r.status = 'PENDING_APPROVAL' AND r.anchor_transaction_id = p_transaction_id
  ) THEN
    RAISE EXCEPTION 'An undo for this repayment is already waiting for approval' USING ERRCODE = '55000';
  END IF;

  IF v_debtor IS NULL THEN
    PERFORM private.apply_undo_repayment(v_user, p_transaction_id, p_reason);
    v_status := 'COMPLETED';
  ELSE
    v_status := 'PENDING_APPROVAL';
  END IF;

  INSERT INTO public.split_change_requests(
    initiator_id, client_request_id, anchor_transaction_id, kind, reason, status, decided_at
  ) VALUES (
    v_user, p_request_id, p_transaction_id, 'UNDO_REPAYMENT', btrim(p_reason), v_status,
    CASE WHEN v_status = 'COMPLETED' THEN now() ELSE NULL END
  ) RETURNING id INTO v_id;
  IF v_status = 'PENDING_APPROVAL' THEN
    INSERT INTO public.split_change_approvals(request_id, participant_id) VALUES (v_id, v_debtor);
  END IF;
  RETURN jsonb_build_object('id', v_id, 'status', v_status);
END;
$$;
REVOKE ALL ON FUNCTION private.request_repayment_undo(uuid, uuid, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.request_repayment_undo(uuid, uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.request_repayment_undo(p_request_id uuid, p_transaction_id uuid, p_reason text)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = pg_catalog, public, private, pg_temp AS $$
  SELECT private.request_repayment_undo(p_request_id, p_transaction_id, p_reason);
$$;
REVOKE ALL ON FUNCTION public.request_repayment_undo(uuid, uuid, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.request_repayment_undo(uuid, uuid, text) TO authenticated;

-- The owner withdraws a request that is still waiting.
CREATE OR REPLACE FUNCTION private.cancel_split_change(p_request_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private, pg_temp AS $$
DECLARE v_user uuid := private.require_user(); v_count integer;
BEGIN
  UPDATE public.split_change_requests SET status = 'CANCELLED', decided_at = now()
   WHERE id = p_request_id AND initiator_id = v_user AND status = 'PENDING_APPROVAL';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count = 0 THEN
    RAISE EXCEPTION 'This change request cannot be cancelled' USING ERRCODE = '42501';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION private.cancel_split_change(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.cancel_split_change(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.cancel_split_change(p_request_id uuid)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path = pg_catalog, public, private, pg_temp AS $$
  SELECT private.cancel_split_change(p_request_id);
$$;
REVOKE ALL ON FUNCTION public.cancel_split_change(uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.cancel_split_change(uuid) TO authenticated;

-- Marks an approved edit as re-entered, so the owner's re-enter action goes away.
CREATE OR REPLACE FUNCTION public.mark_split_change_reopened(p_request_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public, private, pg_temp AS $$
BEGIN
  UPDATE public.split_change_requests SET reopened_at = now()
   WHERE id = p_request_id AND initiator_id = (SELECT auth.uid()) AND reopened_at IS NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.mark_split_change_reopened(uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.mark_split_change_reopened(uuid) TO authenticated;
GRANT UPDATE (reopened_at) ON public.split_change_requests TO authenticated;
CREATE POLICY split_change_requests_reopen ON public.split_change_requests FOR UPDATE TO authenticated
  USING (initiator_id = (SELECT auth.uid())) WITH CHECK (initiator_id = (SELECT auth.uid()));

-- Everything the caller needs to show: requests they sent and requests waiting on them.
CREATE OR REPLACE FUNCTION private.split_change_inbox()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private, pg_temp AS $$
DECLARE v_user uuid := private.require_user(); v_result jsonb;
BEGIN
  SELECT COALESCE(jsonb_agg(row_data ORDER BY created_at DESC), '[]'::jsonb) INTO v_result FROM (
    SELECT r.created_at, jsonb_build_object(
      'id', r.id,
      'kind', r.kind,
      'status', r.status,
      'reason', r.reason,
      'created_at', r.created_at,
      'reopened', r.reopened_at IS NOT NULL,
      'proposed', CASE WHEN r.initiator_id = v_user THEN r.proposed ELSE NULL END,
      'direction', CASE WHEN r.initiator_id = v_user THEN 'outgoing' ELSE 'incoming' END,
      'description', t.description,
      'amount', t.amount,
      'initiator_name', COALESCE(ip.full_name, ip.username, 'A registered user'),
      'my_status', COALESCE(me.status, CASE WHEN r.initiator_id = v_user THEN NULL END),
      'waiting_on', COALESCE((
        SELECT jsonb_agg(COALESCE(pp.full_name, pp.username, 'Registered user') ORDER BY pp.id)
          FROM public.split_change_approvals AS wa
          LEFT JOIN public.profiles AS pp ON pp.id = wa.participant_id
         WHERE wa.request_id = r.id AND wa.status = 'PENDING'), '[]'::jsonb)
    ) AS row_data
    FROM public.split_change_requests AS r
    LEFT JOIN public.transactions AS t ON t.id = r.anchor_transaction_id
    LEFT JOIN public.profiles AS ip ON ip.id = r.initiator_id
    LEFT JOIN public.split_change_approvals AS me ON me.request_id = r.id AND me.participant_id = v_user
    WHERE r.initiator_id = v_user OR me.participant_id IS NOT NULL
  ) AS rows;
  RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION private.split_change_inbox() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.split_change_inbox() TO authenticated;

CREATE OR REPLACE FUNCTION public.split_change_inbox()
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = pg_catalog, public, private, pg_temp AS $$
  SELECT private.split_change_inbox();
$$;
REVOKE ALL ON FUNCTION public.split_change_inbox() FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.split_change_inbox() TO authenticated;

NOTIFY pgrst, 'reload schema';
