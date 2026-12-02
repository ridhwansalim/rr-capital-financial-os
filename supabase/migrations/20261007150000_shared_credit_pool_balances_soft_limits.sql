-- Shared pools aggregate card debt for reporting while leaving each account's
-- ledger and account_balances row independent. Credit limits remain soft limits
-- for recording real statement activity, including fees that exceed capacity.

DROP TRIGGER IF EXISTS validate_shared_credit_limit_update
  ON public.shared_credit_limit_groups;

CREATE OR REPLACE VIEW public.shared_credit_pool_balances
WITH (security_invoker = true) AS
SELECT
  g.id AS id,
  g.owner_id,
  g.name,
  g.credit_limit,
  count(a.id)::integer AS linked_card_count,
  COALESCE(sum(GREATEST(0, -COALESCE(b.balance, a.opening_balance, 0))), 0::numeric) AS combined_outstanding,
  g.credit_limit - COALESCE(sum(GREATEST(0, -COALESCE(b.balance, a.opening_balance, 0))), 0::numeric) AS available_credit,
  CASE WHEN g.credit_limit > 0
    THEN COALESCE(sum(GREATEST(0, -COALESCE(b.balance, a.opening_balance, 0))), 0::numeric) / g.credit_limit * 100
    ELSE NULL
  END AS utilization_percent,
  COALESCE(sum(GREATEST(0, -COALESCE(b.balance, a.opening_balance, 0))), 0::numeric) > g.credit_limit AS is_over_limit
FROM public.shared_credit_limit_groups g
LEFT JOIN public.accounts a
  ON a.credit_limit_group_id = g.id
 AND a.type IN ('credit', 'credit_card', 'pay_later')
LEFT JOIN public.account_balances b ON b.id = a.id
GROUP BY g.id, g.owner_id, g.name, g.credit_limit;

GRANT SELECT ON public.shared_credit_pool_balances TO authenticated;
NOTIFY pgrst, 'reload schema';
