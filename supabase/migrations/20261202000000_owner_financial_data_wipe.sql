-- Owner-requested wipe of the caller's financial records (ledgers, accounts,
-- contacts, obligations, savings, budgets, lists). The login, profile, feature
-- flags and AI connection settings are kept. Runs as one transaction: any
-- failure rolls back every delete and every trigger change.
--
-- Immutability guards on posted ledger rows are bypassed only for the duration
-- of this function (DISABLE TRIGGER USER is re-enabled before commit). Retired
-- client request IDs and the reset marker are kept so an offline queue cannot
-- replay cleared entries after the wipe.

CREATE OR REPLACE FUNCTION public.reset_owner_financial_data() RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,public,pg_temp AS $$
DECLARE
 v_owner uuid := private.require_user();
 v_now timestamptz := clock_timestamp();
 v_tables text[] := ARRAY[
  'transactions','obligations','obligation_payments','settlements','recurring_emis','chittis',
  'savings_vaults','savings_vault_movements','savings_goals','savings_goal_contributions',
  'budget_envelopes','transaction_templates','shopping_lists','shopping_list_items',
  'split_groups','split_group_members','shared_credit_limit_groups','account_members',
  'account_health_settings','accounts','contacts','transaction_categories',
  'transaction_reference_tags','parsed_transaction_suggestions','user_search_history'
 ];
 v_t text;
BEGIN
 -- Refuse when another user's record points into this user's data. Deleting
 -- would cascade, null out, or silently change that other user's history.
 IF EXISTS (
      SELECT 1 FROM public.transactions t
      WHERE t.owner_id <> v_owner
        AND (t.from_account_id IN (SELECT id FROM public.accounts WHERE owner_id=v_owner)
          OR t.to_account_id IN (SELECT id FROM public.accounts WHERE owner_id=v_owner)
          OR t.contact_id IN (SELECT id FROM public.contacts WHERE owner_id=v_owner))
    ) OR EXISTS (
      SELECT 1 FROM public.obligations o
      WHERE o.owner_id <> v_owner
        AND (o.contact_id IN (SELECT id FROM public.contacts WHERE owner_id=v_owner)
          OR o.shadow_contact_id IN (SELECT id FROM public.contacts WHERE owner_id=v_owner)
          OR o.initiator_account_id IN (SELECT id FROM public.accounts WHERE owner_id=v_owner)
          OR o.receiver_account_id IN (SELECT id FROM public.accounts WHERE owner_id=v_owner))
    ) OR EXISTS (
      SELECT 1 FROM public.settlements s
      JOIN public.obligations o ON o.id = s.obligation_id
      WHERE o.owner_id = v_owner AND s.initiator_id <> v_owner
    ) OR EXISTS (
      SELECT 1 FROM public.obligation_payments p
      JOIN public.obligations o ON o.id = p.obligation_id
      JOIN public.transactions t ON t.id = p.transaction_id
      WHERE o.owner_id = v_owner AND t.owner_id <> v_owner
    ) THEN
  RAISE EXCEPTION 'Some records are shared with another user and cannot be wiped automatically' USING ERRCODE='55000';
 END IF;

 -- Keep request IDs retired so queued offline retries are rejected after the wipe.
 INSERT INTO private.retired_ledger_request_ids(owner_id, request_id)
   SELECT owner_id, client_request_id FROM public.transactions
   WHERE owner_id=v_owner AND client_request_id IS NOT NULL
   ON CONFLICT DO NOTHING;
 INSERT INTO private.owner_data_resets(owner_id, reset_at) VALUES (v_owner, v_now)
   ON CONFLICT (owner_id) DO UPDATE SET reset_at=EXCLUDED.reset_at;

 FOREACH v_t IN ARRAY v_tables LOOP
  EXECUTE format('ALTER TABLE public.%I DISABLE TRIGGER USER', v_t);
 END LOOP;

 DELETE FROM public.transaction_reference_tags WHERE owner_id=v_owner;
 DELETE FROM public.parsed_transaction_suggestions WHERE owner_id=v_owner;
 DELETE FROM public.obligation_payments WHERE obligation_id IN (SELECT id FROM public.obligations WHERE owner_id=v_owner);
 DELETE FROM public.settlements WHERE obligation_id IN (SELECT id FROM public.obligations WHERE owner_id=v_owner);
 DELETE FROM public.recurring_emis WHERE owner_id=v_owner;
 DELETE FROM public.chittis WHERE owner_id=v_owner;
 DELETE FROM public.savings_vault_movements WHERE vault_id IN (SELECT id FROM public.savings_vaults WHERE user_id=v_owner);
 DELETE FROM public.savings_vaults WHERE user_id=v_owner;
 DELETE FROM public.savings_goal_contributions WHERE owner_id=v_owner;
 DELETE FROM public.savings_goals WHERE owner_id=v_owner;
 DELETE FROM public.budget_envelopes WHERE owner_id=v_owner;
 DELETE FROM public.transaction_templates WHERE owner_id=v_owner;
 DELETE FROM public.shopping_list_items WHERE owner_id=v_owner;
 DELETE FROM public.shopping_lists WHERE owner_id=v_owner;
 DELETE FROM public.split_group_members WHERE group_id IN (SELECT id FROM public.split_groups WHERE owner_id=v_owner);
 DELETE FROM public.split_groups WHERE owner_id=v_owner;
 DELETE FROM public.transactions WHERE owner_id=v_owner;
 DELETE FROM public.obligations WHERE owner_id=v_owner;
 DELETE FROM public.shared_credit_limit_groups WHERE owner_id=v_owner;
 DELETE FROM public.account_members WHERE account_id IN (SELECT id FROM public.accounts WHERE owner_id=v_owner);
 DELETE FROM public.account_health_settings WHERE owner_id=v_owner;
 DELETE FROM public.accounts WHERE owner_id=v_owner;
 DELETE FROM public.contacts WHERE owner_id=v_owner;
 DELETE FROM public.transaction_categories WHERE owner_id=v_owner;
 DELETE FROM public.user_search_history WHERE owner_id=v_owner;

 FOREACH v_t IN ARRAY v_tables LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE TRIGGER USER', v_t);
 END LOOP;

 RETURN v_now;
END $$;

REVOKE ALL ON FUNCTION public.reset_owner_financial_data() FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.reset_owner_financial_data() TO authenticated;
NOTIFY pgrst, 'reload schema';
