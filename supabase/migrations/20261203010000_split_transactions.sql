-- One expense or income paid through several accounts (for example, 40 from the bank
-- and 13 from cash, or 14000 + 2000 + 4000 received into three places). Each line becomes
-- an ordinary single-sided ledger entry posted through the checked path, so ownership,
-- opening-date and balance rules still apply. A private link table records which entries
-- belong to one split; ledger rows themselves are not altered. Everything posts in one
-- transaction: a failure leaves no partial split.

CREATE TABLE IF NOT EXISTS private.payment_group_lines (
  group_id uuid NOT NULL,
  owner_id uuid NOT NULL REFERENCES auth.users(id),
  transaction_id uuid NOT NULL UNIQUE REFERENCES public.transactions(id) ON DELETE CASCADE,
  total_amount numeric(14,2) NOT NULL,
  PRIMARY KEY (group_id, transaction_id)
);
REVOKE ALL ON private.payment_group_lines FROM PUBLIC, anon, authenticated, service_role;

DROP FUNCTION IF EXISTS public.post_grouped_payment(uuid, numeric, uuid, text, timestamptz, jsonb);

CREATE OR REPLACE FUNCTION public.post_split_transaction(
  p_group_id uuid, p_total numeric, p_direction text, p_description text,
  p_created_at timestamptz, p_lines jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,public,pg_temp AS $$
DECLARE
 v_owner uuid := private.require_user();
 s jsonb;
 v_sum numeric(14,2) := 0;
 v_amt numeric(14,2);
 v_tx uuid;
 v_ids jsonb := '[]'::jsonb;
 v_count integer;
BEGIN
 IF p_group_id IS NULL OR p_total IS NULL OR p_total <= 0 THEN
   RAISE EXCEPTION 'Enter an amount greater than zero' USING ERRCODE='22023';
 END IF;
 IF p_direction NOT IN ('expense', 'income') THEN
   RAISE EXCEPTION 'A split must be an expense or an income' USING ERRCODE='22023';
 END IF;
 IF p_description IS NULL OR btrim(p_description) = '' THEN
   RAISE EXCEPTION 'Enter a description' USING ERRCODE='22023';
 END IF;
 IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) NOT BETWEEN 2 AND 10 THEN
   RAISE EXCEPTION 'Choose between 2 and 10 accounts' USING ERRCODE='22023';
 END IF;

 -- A retry of an already-posted split returns the same entries instead of posting again.
 IF EXISTS (SELECT 1 FROM private.payment_group_lines WHERE group_id=p_group_id AND owner_id=v_owner) THEN
   RETURN (SELECT jsonb_agg(transaction_id ORDER BY transaction_id) FROM private.payment_group_lines WHERE group_id=p_group_id AND owner_id=v_owner);
 END IF;

 -- Validate every line before posting anything.
 FOR s IN SELECT value FROM jsonb_array_elements(p_lines) LOOP
   v_amt := (s->>'amount')::numeric(14,2);
   IF v_amt IS NULL OR v_amt <= 0 THEN
     RAISE EXCEPTION 'Each split amount must be greater than zero' USING ERRCODE='22023';
   END IF;
   IF s->>'request_id' IS NULL OR s->>'account_id' IS NULL THEN
     RAISE EXCEPTION 'Each split line needs an account and request id' USING ERRCODE='22023';
   END IF;
   v_sum := v_sum + v_amt;
 END LOOP;
 IF v_sum <> p_total::numeric(14,2) THEN
   RAISE EXCEPTION 'Split amounts must add up to the total' USING ERRCODE='22023';
 END IF;
 SELECT count(DISTINCT s->>'account_id') INTO v_count FROM jsonb_array_elements(p_lines) s;
 IF v_count <> jsonb_array_length(p_lines) THEN
   RAISE EXCEPTION 'Each split line must use a different account' USING ERRCODE='22023';
 END IF;

 FOR s IN SELECT value FROM jsonb_array_elements(p_lines) LOOP
   v_tx := private.post_ledger_transaction_checked(
     (s->>'request_id')::uuid,
     CASE WHEN p_direction = 'expense' THEN (s->>'account_id')::uuid ELSE NULL END,
     CASE WHEN p_direction = 'income' THEN (s->>'account_id')::uuid ELSE NULL END,
     (s->>'amount')::numeric(14,2), 0, p_description, COALESCE(p_created_at, now()),
     NULL, NULL, NULL, NULL
   );
   INSERT INTO private.payment_group_lines(group_id, owner_id, transaction_id, total_amount)
   VALUES (p_group_id, v_owner, v_tx, p_total::numeric(14,2))
   ON CONFLICT (transaction_id) DO NOTHING;
   v_ids := v_ids || to_jsonb(v_tx::text);
 END LOOP;

 RETURN v_ids;
END $$;

REVOKE ALL ON FUNCTION public.post_split_transaction(uuid, numeric, text, text, timestamptz, jsonb) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.post_split_transaction(uuid, numeric, text, text, timestamptz, jsonb) TO authenticated;
NOTIFY pgrst, 'reload schema';
