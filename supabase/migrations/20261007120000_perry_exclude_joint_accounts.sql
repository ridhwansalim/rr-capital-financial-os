-- Keep Perry's fixed personal summary from presenting joint-account balances
-- as wholly personal. This migration must follow account_members creation.
CREATE OR REPLACE FUNCTION private.personal_summary()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $$
DECLARE
  v_user uuid;
  v_summary jsonb;
BEGIN
  v_user := private.require_user();
  PERFORM private.assert_perry_owner(v_user);

  WITH personal_transactions AS MATERIALIZED (
    SELECT t.id, t.from_account_id, t.to_account_id, t.amount,
           COALESCE(t.fee_amount, 0) AS fee_amount, t.created_at
      FROM public.transactions AS t
     WHERE t.owner_id = v_user
       AND t.initiator_profile_id = v_user
       AND t.status = 'COMPLETED'
       AND t.tagged_profile_id IS NULL
       AND t.contact_id IS NULL
       AND (t.from_account_id IS NULL OR EXISTS (
         SELECT 1 FROM public.accounts AS source_account
          WHERE source_account.id = t.from_account_id
            AND source_account.owner_id = v_user
       ))
       AND (t.to_account_id IS NULL OR EXISTS (
         SELECT 1 FROM public.accounts AS destination_account
          WHERE destination_account.id = t.to_account_id
            AND destination_account.owner_id = v_user
       ))
       AND NOT EXISTS (
         SELECT 1 FROM public.account_members AS member
          WHERE member.status IN ('PENDING', 'ACCEPTED')
            AND (member.account_id = t.from_account_id OR member.account_id = t.to_account_id)
       )
       AND NOT EXISTS (
         SELECT 1 FROM public.obligations AS o
          WHERE o.related_transaction_id = t.id
       )
       AND NOT EXISTS (
         SELECT 1 FROM public.obligation_payments AS p
          WHERE p.transaction_id = t.id
       )
       AND NOT EXISTS (
         SELECT 1 FROM private.transaction_corrections AS c
          WHERE c.original_transaction_id = t.id
             OR c.replacement_transaction_id = t.id
       )
       AND NOT EXISTS (
         SELECT 1 FROM private.chitti_action_requests AS c
          WHERE c.transaction_id = t.id
       )
       AND NOT EXISTS (
         SELECT 1 FROM private.emi_bank_action_requests AS e
          WHERE e.transaction_id = t.id
       )
  )
  SELECT jsonb_build_object(
    'as_of', statement_timestamp(),
    'accounts', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'name', a.name,
        'type', a.type,
        'personal_balance', a.opening_balance + COALESCE((
          SELECT sum(
            CASE WHEN t.to_account_id = a.id THEN t.amount ELSE 0 END
            - CASE WHEN t.from_account_id = a.id THEN t.amount + t.fee_amount ELSE 0 END
          )
          FROM personal_transactions AS t
          WHERE t.to_account_id = a.id OR t.from_account_id = a.id
        ), 0)
      ) ORDER BY a.created_at, a.id)
      FROM public.accounts AS a
      WHERE a.owner_id = v_user
        AND NOT EXISTS (
          SELECT 1 FROM public.account_members AS member
           WHERE member.account_id = a.id
             AND member.status IN ('PENDING', 'ACCEPTED')
        )
    ), '[]'::jsonb),
    'ledger', (
      SELECT jsonb_build_object(
        'completed_personal_transaction_count', count(*),
        'completed_personal_income_total', COALESCE(sum(
          CASE WHEN t.to_account_id IS NOT NULL AND t.from_account_id IS NULL
               THEN t.amount ELSE 0 END
        ), 0),
        'completed_personal_expense_total', COALESCE(sum(
          CASE WHEN t.from_account_id IS NOT NULL AND t.to_account_id IS NULL
               THEN t.amount + t.fee_amount ELSE 0 END
        ), 0),
        'completed_personal_transfer_total', COALESCE(sum(
          CASE WHEN t.from_account_id IS NOT NULL AND t.to_account_id IS NOT NULL
               THEN t.amount ELSE 0 END
        ), 0),
        'first_completed_at', min(t.created_at),
        'last_completed_at', max(t.created_at)
      ) FROM personal_transactions AS t
    )
  ) INTO v_summary;

  RETURN v_summary;
END;
$$;

NOTIFY pgrst, 'reload schema';
