-- Owner-confirmed deletion of one account together with its ledger history.
-- The caller must type the account's exact name. Refuses (and changes nothing)
-- when the account is shared, linked to other users' records, or tied to
-- schedules, debts or savings that would be silently altered. Runs as one
-- transaction; user triggers are disabled only inside it and re-enabled before
-- commit. Offline retries of deleted entries are rejected via retired request IDs.

CREATE OR REPLACE FUNCTION public.delete_account_with_history(p_account_id uuid, p_confirm_name text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,public,pg_temp AS $$
DECLARE
 v_owner uuid := private.require_user();
 v_name text;
 v_secondary uuid;
 v_deleted integer;
 v_tables text[] := ARRAY['transactions','obligation_payments','parsed_transaction_suggestions','transaction_reference_tags','account_health_settings','accounts'];
 v_t text;
BEGIN
 SELECT name, secondary_owner_id INTO v_name, v_secondary FROM public.accounts WHERE id=p_account_id AND owner_id=v_owner;
 IF NOT FOUND THEN RAISE EXCEPTION 'Account not found' USING ERRCODE='42501'; END IF;
 IF p_confirm_name IS NULL OR btrim(p_confirm_name) <> btrim(v_name) THEN
   RAISE EXCEPTION 'Type the exact account name to confirm deletion' USING ERRCODE='22023';
 END IF;
 IF v_secondary IS NOT NULL OR EXISTS (SELECT 1 FROM public.account_members WHERE account_id=p_account_id) THEN
   RAISE EXCEPTION 'Remove shared access to this account before deleting it' USING ERRCODE='55000';
 END IF;
 IF EXISTS (SELECT 1 FROM public.transactions t WHERE t.owner_id<>v_owner AND (t.from_account_id=p_account_id OR t.to_account_id=p_account_id)) THEN
   RAISE EXCEPTION 'Other users have entries on this account; it cannot be deleted' USING ERRCODE='55000';
 END IF;
 IF EXISTS (SELECT 1 FROM public.obligation_payments p
            JOIN public.transactions t ON t.id=p.transaction_id
            JOIN public.obligations o ON o.id=p.obligation_id
            WHERE (t.from_account_id=p_account_id OR t.to_account_id=p_account_id)
              AND (t.owner_id<>v_owner OR o.owner_id<>v_owner)) THEN
   RAISE EXCEPTION 'Debt payments on this account belong to another user; it cannot be deleted' USING ERRCODE='55000';
 END IF;
 IF EXISTS (SELECT 1 FROM public.obligations o WHERE o.initiator_account_id=p_account_id OR o.receiver_account_id=p_account_id) THEN
   RAISE EXCEPTION 'Debts or requests use this account; settle or remove them first' USING ERRCODE='55000';
 END IF;
 IF EXISTS (SELECT 1 FROM public.savings_vault_movements m WHERE m.account_id=p_account_id) THEN
   RAISE EXCEPTION 'Savings vault movements use this account; remove or move them first' USING ERRCODE='55000';
 END IF;
 IF EXISTS (SELECT 1 FROM public.recurring_emis WHERE account_id=p_account_id) THEN
   RAISE EXCEPTION 'Scheduled EMIs use this account; remove them first' USING ERRCODE='55000';
 END IF;

 -- Keep retired offline request IDs so queued retries cannot recreate deleted entries.
 INSERT INTO private.retired_ledger_request_ids(owner_id, request_id)
   SELECT owner_id, client_request_id FROM public.transactions
   WHERE owner_id=v_owner AND client_request_id IS NOT NULL
     AND (from_account_id=p_account_id OR to_account_id=p_account_id)
   ON CONFLICT DO NOTHING;

 FOREACH v_t IN ARRAY v_tables LOOP
  EXECUTE format('ALTER TABLE public.%I DISABLE TRIGGER USER', v_t);
 END LOOP;

 DELETE FROM public.obligation_payments WHERE transaction_id IN (
   SELECT id FROM public.transactions WHERE owner_id=v_owner AND (from_account_id=p_account_id OR to_account_id=p_account_id));
 DELETE FROM public.parsed_transaction_suggestions WHERE transaction_id IN (
   SELECT id FROM public.transactions WHERE owner_id=v_owner AND (from_account_id=p_account_id OR to_account_id=p_account_id));
 DELETE FROM public.transaction_reference_tags WHERE transaction_id IN (
   SELECT id FROM public.transactions WHERE owner_id=v_owner AND (from_account_id=p_account_id OR to_account_id=p_account_id));
 DELETE FROM public.transactions WHERE owner_id=v_owner AND (from_account_id=p_account_id OR to_account_id=p_account_id);
 GET DIAGNOSTICS v_deleted = ROW_COUNT;
 DELETE FROM public.account_health_settings WHERE account_id=p_account_id;
 DELETE FROM public.accounts WHERE id=p_account_id AND owner_id=v_owner;

 FOREACH v_t IN ARRAY v_tables LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE TRIGGER USER', v_t);
 END LOOP;

 RETURN v_deleted;
END $$;

REVOKE ALL ON FUNCTION public.delete_account_with_history(uuid, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.delete_account_with_history(uuid, text) TO authenticated;
NOTIFY pgrst, 'reload schema';
