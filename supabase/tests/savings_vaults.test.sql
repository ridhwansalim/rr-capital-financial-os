-- Run after 20261008130000_secret_savings_vaults.sql through the isolated replay harness.
SELECT plan(13);
BEGIN;

INSERT INTO auth.users(id, email, raw_user_meta_data) VALUES
  ('00000000-0000-4000-a000-000000001201', 'vault-owner@example.invalid', '{}'),
  ('00000000-0000-4000-a000-000000001202', 'vault-other@example.invalid', '{}');
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-a000-000000001201', true);
SET LOCAL ROLE authenticated;

INSERT INTO public.accounts(id, owner_id, name, type, credit_limit, opening_balance, opening_date)
VALUES ('10000000-0000-4000-a000-000000001201', '00000000-0000-4000-a000-000000001201',
  'Vault test bank', 'bank', 0, 1000, (statement_timestamp() AT TIME ZONE 'Asia/Kolkata')::date);
INSERT INTO public.savings_vaults(id, user_id, name, target_amount)
VALUES ('30000000-0000-4000-a000-000000001201', '00000000-0000-4000-a000-000000001201', 'Emergency', 5000);

SELECT is((SELECT current_balance FROM public.savings_vaults WHERE id='30000000-0000-4000-a000-000000001201'), 0::numeric, 'new vault starts at zero');
SELECT is((SELECT exclude_from_liquidity FROM public.savings_vaults WHERE id='30000000-0000-4000-a000-000000001201'), true, 'new vault is excluded from spendable liquidity by default');
SELECT throws_ok($$UPDATE public.savings_vaults SET current_balance=1 WHERE id='30000000-0000-4000-a000-000000001201'$$, '42501', 'Vault balances must be changed through a linked contribution or withdrawal.', 'direct balance changes are blocked');
UPDATE public.savings_vaults SET target_amount=6000, color='indigo' WHERE id='30000000-0000-4000-a000-000000001201';
SELECT is((SELECT target_amount FROM public.savings_vaults WHERE id='30000000-0000-4000-a000-000000001201'), 6000::numeric, 'owner can update vault metadata');

SELECT isnt(public.adjust_savings_vault_balance(
  '30000000-0000-4000-a000-000000001201', '10000000-0000-4000-a000-000000001201', 250, 'contribution',
  '40000000-0000-4000-a000-000000001201'), null::uuid, 'contribution returns its linked ledger transaction id');
SELECT is((SELECT current_balance FROM public.savings_vaults WHERE id='30000000-0000-4000-a000-000000001201'), 250::numeric, 'contribution updates the vault balance');
SELECT is((SELECT balance FROM public.account_balances WHERE id='10000000-0000-4000-a000-000000001201'), 1000::numeric, 'vault contribution leaves bank balance unchanged');
SELECT is((SELECT count(*)::integer FROM public.transactions WHERE savings_vault_movement_id IS NOT NULL AND from_account_id IS NULL AND to_account_id IS NULL), 1, 'movement is recorded as a linked transaction without changing an account ledger balance');

SELECT public.adjust_savings_vault_balance(
  '30000000-0000-4000-a000-000000001201', '10000000-0000-4000-a000-000000001201', 50, 'withdrawal',
  '40000000-0000-4000-a000-000000001202');
SELECT is((SELECT current_balance FROM public.savings_vaults WHERE id='30000000-0000-4000-a000-000000001201'), 200::numeric, 'withdrawal reduces the vault balance');
SELECT is((SELECT count(*)::integer FROM public.savings_vault_movements WHERE vault_id='30000000-0000-4000-a000-000000001201'), 2, 'contribution and withdrawal are both linked to the vault movement ledger');
SELECT throws_ok($$SELECT public.adjust_savings_vault_balance('30000000-0000-4000-a000-000000001201','10000000-0000-4000-a000-000000001201',500,'withdrawal','40000000-0000-4000-a000-000000001203')$$, '22023', 'The vault does not have enough balance for this withdrawal.', 'withdrawal cannot exceed vault balance');
UPDATE public.savings_vaults SET exclude_from_liquidity=false WHERE id='30000000-0000-4000-a000-000000001201';
SELECT is((SELECT exclude_from_liquidity FROM public.savings_vaults WHERE id='30000000-0000-4000-a000-000000001201'), false, 'owner can toggle liquidity exclusion');

RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-a000-000000001202', true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*)::integer FROM public.savings_vaults WHERE id='30000000-0000-4000-a000-000000001201'), 0, 'other users cannot read private vaults');

RESET ROLE;
ROLLBACK;
SELECT * FROM finish();
