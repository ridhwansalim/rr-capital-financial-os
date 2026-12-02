-- Only normalized parser output is synced. Raw SMS/notification bodies are not accepted.
CREATE TABLE public.parsed_transaction_suggestions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  candidate_key text NOT NULL CHECK (candidate_key ~ '^[0-9a-f]{8,64}$'),
  amount numeric(14,2) NOT NULL CHECK (amount > 0 AND amount <= 1000000000),
  direction text NOT NULL CHECK (direction IN ('expense', 'income')),
  description text NOT NULL CHECK (length(description) BETWEEN 1 AND 100),
  bank text NOT NULL DEFAULT '' CHECK (length(bank) <= 80),
  account_suffix text NOT NULL DEFAULT '' CHECK (account_suffix ~ '^[0-9]{0,6}$'),
  source text NOT NULL CHECK (source IN ('sms', 'notification')),
  received_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'dismissed', 'saved')),
  resolved_at timestamptz,
  ledger_request_id uuid NOT NULL,
  transaction_id uuid REFERENCES public.transactions(id) ON DELETE SET NULL,
  UNIQUE (owner_id, candidate_key),
  UNIQUE (owner_id, ledger_request_id)
);
CREATE INDEX parsed_transaction_suggestions_pending_idx
  ON public.parsed_transaction_suggestions(owner_id, received_at DESC) WHERE status = 'pending';
ALTER TABLE public.parsed_transaction_suggestions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.parsed_transaction_suggestions FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.parsed_transaction_suggestions TO authenticated;
CREATE POLICY parsed_transaction_suggestions_own ON public.parsed_transaction_suggestions
  FOR SELECT TO authenticated USING (owner_id = (SELECT auth.uid()));

CREATE FUNCTION public.import_parsed_transaction_suggestions(p_owner_id uuid, p_candidates jsonb)
RETURNS SETOF public.parsed_transaction_suggestions
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_item jsonb; v_key text; v_request uuid; v_transaction uuid; v_amount numeric;
BEGIN
  IF auth.uid() IS NULL OR p_owner_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Account mismatch' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_candidates) IS DISTINCT FROM 'array' OR jsonb_array_length(p_candidates) > 50 THEN
    RAISE EXCEPTION 'Expected at most 50 parsed summaries' USING ERRCODE = '22023';
  END IF;
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_candidates) LOOP
    v_key := v_item->>'id';
    IF v_key IS NULL OR v_key !~ '^[0-9a-f]{8,64}$' THEN
      RAISE EXCEPTION 'Invalid candidate key' USING ERRCODE = '22023';
    END IF;
    v_amount := (v_item->>'amount')::numeric;
    IF v_amount IS NULL OR v_amount <= 0 OR v_amount > 1000000000 OR v_amount <> round(v_amount, 2) THEN
      RAISE EXCEPTION 'Invalid candidate amount' USING ERRCODE = '22023';
    END IF;
    -- Stable across devices, retries and offline drafts; ledger uniqueness is owner-scoped.
    v_request := lpad(left(v_key, 32), 32, '0')::uuid;
    SELECT t.id INTO v_transaction FROM public.transactions t
      WHERE t.owner_id = p_owner_id AND t.client_request_id = v_request;
    INSERT INTO public.parsed_transaction_suggestions(
      owner_id, candidate_key, amount, direction, description, bank, account_suffix,
      source, received_at, ledger_request_id, status, resolved_at, transaction_id
    ) VALUES (
      p_owner_id, v_key, v_amount, v_item->>'direction', left(btrim(v_item->>'description'), 100),
      left(coalesce(v_item->>'bank', ''), 80), coalesce(v_item->>'accountSuffix', ''),
      v_item->>'source', to_timestamp((v_item->>'receivedAt')::double precision / 1000), v_request,
      CASE WHEN v_transaction IS NULL THEN 'pending' ELSE 'saved' END,
      CASE WHEN v_transaction IS NULL THEN NULL ELSE clock_timestamp() END, v_transaction
    ) ON CONFLICT (owner_id, candidate_key) DO NOTHING;
  END LOOP;
  RETURN QUERY SELECT s.* FROM public.parsed_transaction_suggestions s
    WHERE s.owner_id = p_owner_id AND s.candidate_key IN (SELECT value->>'id' FROM jsonb_array_elements(p_candidates));
END $$;

CREATE FUNCTION public.dismiss_parsed_transaction_suggestion(p_owner_id uuid, p_candidate_key text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR p_owner_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Account mismatch' USING ERRCODE = '42501';
  END IF;
  UPDATE public.parsed_transaction_suggestions SET status = 'dismissed', resolved_at = clock_timestamp()
    WHERE owner_id = p_owner_id AND candidate_key = p_candidate_key AND status = 'pending';
END $$;

-- Saving through the existing ledger flow resolves the inbox atomically, including offline retries.
CREATE FUNCTION private.resolve_parsed_transaction_suggestion()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.parsed_transaction_suggestions SET status = 'saved', resolved_at = clock_timestamp(), transaction_id = NEW.id
    WHERE owner_id = NEW.owner_id AND ledger_request_id = NEW.client_request_id AND status <> 'saved';
  RETURN NEW;
END $$;
CREATE TRIGGER resolve_parsed_transaction_suggestion
  AFTER INSERT ON public.transactions FOR EACH ROW
  WHEN (NEW.client_request_id IS NOT NULL) EXECUTE FUNCTION private.resolve_parsed_transaction_suggestion();

REVOKE ALL ON FUNCTION public.import_parsed_transaction_suggestions(uuid, jsonb) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.dismiss_parsed_transaction_suggestion(uuid, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.resolve_parsed_transaction_suggestion() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.import_parsed_transaction_suggestions(uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.dismiss_parsed_transaction_suggestion(uuid, text) TO authenticated;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.parsed_transaction_suggestions;
  END IF;
END $$;
