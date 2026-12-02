-- Run after all migrations in an isolated local database. Synthetic fixtures
-- are rolled back and never touch a hosted Supabase project.
SELECT plan(21);
BEGIN;

INSERT INTO auth.users(id, email, raw_user_meta_data) VALUES
  ('00000000-0000-4000-a000-000000000515', 'account-edit@example.invalid', '{}');
INSERT INTO public.accounts(id, owner_id, name, type, credit_limit, opening_balance, opening_date) VALUES
  ('10000000-0000-4000-a000-000000000515', '00000000-0000-4000-a000-000000000515', 'Original bank', 'bank', 0, 1000, (statement_timestamp() AT TIME ZONE 'Asia/Kolkata')::date),
  ('10000000-0000-4000-a000-000000000516', '00000000-0000-4000-a000-000000000515', 'Original card', 'credit_card', 20000, -10000, (statement_timestamp() AT TIME ZONE 'Asia/Kolkata')::date),
  ('10000000-0000-4000-a000-000000000517', '00000000-0000-4000-a000-000000000515', 'Convertible account', 'bank', 0, 8000, (statement_timestamp() AT TIME ZONE 'Asia/Kolkata')::date);

SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-a000-000000000515', true);
SET LOCAL ROLE authenticated;

SELECT isnt(public.update_account_profile_and_adjustment(
  p_account_id => '10000000-0000-4000-a000-000000000515',
  p_name => 'Edited bank', p_type => 'bank', p_institution => 'Synthetic Bank',
  p_card_network => NULL, p_last_four => NULL, p_credit_limit => 0,
  p_credit_limit_group_id => NULL, p_statement_day => NULL, p_due_day => NULL,
  p_notes => NULL, p_opening_balance => 1500, p_opening_date => (statement_timestamp() AT TIME ZONE 'Asia/Kolkata')::date,
  p_adjustment => 0, p_link_credit_account_id => NULL
), NULL::uuid, 'opening balance edit creates an adjustment row');
SELECT is((SELECT opening_balance FROM public.accounts WHERE id='10000000-0000-4000-a000-000000000515'), 1000::numeric, 'original bank opening baseline is preserved');
SELECT is((SELECT balance FROM public.account_balances WHERE id='10000000-0000-4000-a000-000000000515'), 1500::numeric, 'bank balance reflects the requested value exactly once');
SELECT is((SELECT count(*)::integer FROM public.transactions WHERE to_account_id='10000000-0000-4000-a000-000000000515' OR from_account_id='10000000-0000-4000-a000-000000000515'), 1, 'one bank adjustment row is recorded');
SELECT is((SELECT from_account_id FROM public.transactions WHERE to_account_id='10000000-0000-4000-a000-000000000515' OR from_account_id='10000000-0000-4000-a000-000000000515'), NULL::uuid, 'positive adjustment is an inflow');
SELECT is((SELECT to_account_id FROM public.transactions WHERE to_account_id='10000000-0000-4000-a000-000000000515' OR from_account_id='10000000-0000-4000-a000-000000000515'), '10000000-0000-4000-a000-000000000515'::uuid, 'positive adjustment targets the edited account');
SELECT is((SELECT amount FROM public.transactions WHERE to_account_id='10000000-0000-4000-a000-000000000515' OR from_account_id='10000000-0000-4000-a000-000000000515'), 500::numeric, 'bank adjustment posts only the difference');
SELECT is((SELECT description FROM public.transactions WHERE to_account_id='10000000-0000-4000-a000-000000000515' OR from_account_id='10000000-0000-4000-a000-000000000515'), 'Balance adjustment - Edited bank', 'bank row is clearly identified as a balance adjustment');

SELECT isnt(public.update_account_profile_and_adjustment(
  p_account_id => '10000000-0000-4000-a000-000000000516',
  p_name => 'Edited card', p_type => 'credit_card', p_institution => NULL,
  p_card_network => NULL, p_last_four => NULL, p_credit_limit => 20000,
  p_credit_limit_group_id => NULL, p_statement_day => NULL, p_due_day => NULL,
  p_notes => NULL, p_opening_balance => -12000, p_opening_date => (statement_timestamp() AT TIME ZONE 'Asia/Kolkata')::date,
  p_adjustment => 0, p_link_credit_account_id => NULL
), NULL::uuid, 'card opening outstanding edit creates an adjustment row');
SELECT is((SELECT opening_balance FROM public.accounts WHERE id='10000000-0000-4000-a000-000000000516'), -10000::numeric, 'original card opening baseline is preserved');
SELECT is((SELECT balance FROM public.account_balances WHERE id='10000000-0000-4000-a000-000000000516'), -12000::numeric, 'card outstanding reflects the requested value exactly once');
SELECT is((SELECT from_account_id FROM public.transactions WHERE to_account_id='10000000-0000-4000-a000-000000000516' OR from_account_id='10000000-0000-4000-a000-000000000516'), '10000000-0000-4000-a000-000000000516'::uuid, 'increased card debt is an account outflow');
SELECT is((SELECT to_account_id FROM public.transactions WHERE to_account_id='10000000-0000-4000-a000-000000000516' OR from_account_id='10000000-0000-4000-a000-000000000516'), NULL::uuid, 'increased card debt has no destination account');
SELECT is((SELECT amount FROM public.transactions WHERE to_account_id='10000000-0000-4000-a000-000000000516' OR from_account_id='10000000-0000-4000-a000-000000000516'), 2000::numeric, 'card adjustment posts only the difference');

SELECT isnt(public.update_account_profile_and_adjustment(
  p_account_id => '10000000-0000-4000-a000-000000000517',
  p_name => 'Converted card', p_type => 'credit_card', p_institution => NULL,
  p_card_network => 'Visa', p_last_four => '5512', p_credit_limit => 10000,
  p_credit_limit_group_id => NULL, p_statement_day => 10, p_due_day => 25,
  p_notes => NULL, p_opening_balance => -2000, p_opening_date => (statement_timestamp() AT TIME ZONE 'Asia/Kolkata')::date,
  p_adjustment => 0, p_link_credit_account_id => NULL
), NULL::uuid, 'type conversion with a new opening balance creates one adjustment');
SELECT is((SELECT opening_balance FROM public.accounts WHERE id='10000000-0000-4000-a000-000000000517'), -8000::numeric, 'type conversion normalizes the preserved baseline polarity');
SELECT is((SELECT balance FROM public.account_balances WHERE id='10000000-0000-4000-a000-000000000517'), -2000::numeric, 'type conversion reaches the requested balance exactly once');
SELECT is((SELECT to_account_id FROM public.transactions WHERE to_account_id='10000000-0000-4000-a000-000000000517' OR from_account_id='10000000-0000-4000-a000-000000000517'), '10000000-0000-4000-a000-000000000517'::uuid, 'converted card adjustment is posted to the account');
SELECT is((SELECT amount FROM public.transactions WHERE to_account_id='10000000-0000-4000-a000-000000000517' OR from_account_id='10000000-0000-4000-a000-000000000517'), 6000::numeric, 'type conversion posts the difference from normalized baseline');

SELECT throws_ok($$SELECT public.update_account_profile_and_adjustment(
  p_account_id => '10000000-0000-4000-a000-000000000515',
  p_name => 'Must roll back', p_type => 'bank', p_institution => NULL,
  p_card_network => NULL, p_last_four => NULL, p_credit_limit => 0,
  p_credit_limit_group_id => NULL, p_statement_day => NULL, p_due_day => NULL,
  p_notes => NULL, p_opening_balance => 1000, p_opening_date => (statement_timestamp() AT TIME ZONE 'Asia/Kolkata')::date,
  p_adjustment => 1000000000001, p_link_credit_account_id => NULL
)$$, '22023', 'Balance correction is too large', 'failed adjustment rejects and rolls back the whole profile edit');
SELECT is((SELECT name FROM public.accounts WHERE id='10000000-0000-4000-a000-000000000515'), 'Edited bank', 'failed RPC leaves account profile unchanged');

RESET ROLE;
ROLLBACK;
SELECT * FROM finish();
