-- Verify joint account access requires an explicit invite acceptance.
-- Run through supabase/tests/run-clean-replay.ps1 against an isolated database.
SELECT plan(23);
BEGIN;

INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES
  ('00000000-0000-4000-a000-000000000801','joint-owner@example.invalid','{}'),
  ('00000000-0000-4000-a000-000000000802','joint-secondary@example.invalid','{}');

SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-a000-000000000801',true);
SET LOCAL ROLE authenticated;

INSERT INTO public.accounts(id,owner_id,secondary_owner_id,name,type,credit_limit,opening_balance,opening_date)
VALUES ('10000000-0000-4000-a000-000000000801',
  '00000000-0000-4000-a000-000000000801',
  '00000000-0000-4000-a000-000000000802',
  'Joint test bank','bank',0,100,(statement_timestamp() AT TIME ZONE 'Asia/Kolkata')::date);

SELECT is((SELECT count(*)::integer FROM public.accounts WHERE id='10000000-0000-4000-a000-000000000801'),1,'owner can read the account immediately');
SELECT is((SELECT status FROM public.account_members WHERE account_id='10000000-0000-4000-a000-000000000801' AND profile_id='00000000-0000-4000-a000-000000000802'),'PENDING','assigning a co-owner creates a pending invitation');
SELECT public.post_ledger_transaction('20000000-0000-4000-a000-000000000801','10000000-0000-4000-a000-000000000801',NULL,10,0,'Owner entry',now());
SELECT is((SELECT balance FROM public.account_balances WHERE id='10000000-0000-4000-a000-000000000801'),90::numeric,'owner balance includes own ledger entry');

RESET ROLE;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-a000-000000000802',true);
SET LOCAL ROLE authenticated;

SELECT is((SELECT count(*)::integer FROM public.accounts WHERE id='10000000-0000-4000-a000-000000000801'),0,'invitee cannot read account before acceptance');
SELECT is((SELECT count(*)::integer FROM public.account_balances WHERE id='10000000-0000-4000-a000-000000000801'),0,'invitee cannot read account balance before acceptance');
SELECT is((SELECT status FROM public.account_members WHERE account_id='10000000-0000-4000-a000-000000000801' AND profile_id='00000000-0000-4000-a000-000000000802'),'PENDING','invitee can see their pending invitation');
SELECT is((SELECT account_name FROM public.list_pending_account_invites() WHERE account_id='10000000-0000-4000-a000-000000000801'),'Joint test bank','invitation includes the account name');
UPDATE public.accounts SET notes='must not be visible' WHERE id='10000000-0000-4000-a000-000000000801';
SELECT is((SELECT notes FROM public.accounts WHERE id='10000000-0000-4000-a000-000000000801'),NULL::text,'invitee cannot update the account before acceptance');
SELECT throws_ok($$SELECT public.post_ledger_transaction('20000000-0000-4000-a000-000000000802','10000000-0000-4000-a000-000000000801',NULL,25,0,'Blocked entry',now())$$,'42501','Account does not belong to the participant','invitee cannot post transactions before acceptance');

RESET ROLE;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-a000-000000000801',true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT notes FROM public.accounts WHERE id='10000000-0000-4000-a000-000000000801'),NULL::text,'invitee account update did not change owner-visible data');

RESET ROLE;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-a000-000000000802',true);
SET LOCAL ROLE authenticated;
SELECT public.accept_account_invite((SELECT id FROM public.account_members WHERE account_id='10000000-0000-4000-a000-000000000801' AND profile_id='00000000-0000-4000-a000-000000000802'));
SELECT is((SELECT count(*)::integer FROM public.accounts WHERE id='10000000-0000-4000-a000-000000000801'),1,'accepted invitee can read the account');
SELECT is((SELECT balance FROM public.account_balances WHERE id='10000000-0000-4000-a000-000000000801'),90::numeric,'accepted invitee can read the shared balance');
SELECT is((SELECT count(*)::integer FROM public.transactions WHERE from_account_id='10000000-0000-4000-a000-000000000801'),1,'accepted invitee can read the existing ledger');
UPDATE public.accounts SET notes='updated by accepted co-owner' WHERE id='10000000-0000-4000-a000-000000000801';
SELECT is((SELECT notes FROM public.accounts WHERE id='10000000-0000-4000-a000-000000000801'),'updated by accepted co-owner','accepted co-owner can update account details');
SELECT public.post_ledger_transaction('20000000-0000-4000-a000-000000000802','10000000-0000-4000-a000-000000000801',NULL,25,0,'Co-owner entry',now());
SELECT is((SELECT owner_id FROM public.transactions WHERE description='Co-owner entry'),'00000000-0000-4000-a000-000000000802'::uuid,'co-owner transaction stays attributed to the submitter');
SELECT is((SELECT balance FROM public.account_balances WHERE id='10000000-0000-4000-a000-000000000801'),65::numeric,'accepted co-owner ledger entry changes shared balance');

RESET ROLE;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-a000-000000000801',true);
SET LOCAL ROLE authenticated;

SELECT is((SELECT balance FROM public.account_balances WHERE id='10000000-0000-4000-a000-000000000801'),65::numeric,'owner sees the accepted co-owner balance change');
SELECT is((SELECT count(*)::integer FROM public.transactions WHERE from_account_id='10000000-0000-4000-a000-000000000801'),2,'owner sees both users ledger entries');
SELECT is((SELECT notes FROM public.accounts WHERE id='10000000-0000-4000-a000-000000000801'),'updated by accepted co-owner','owner sees accepted co-owner account updates');

INSERT INTO public.accounts(id,owner_id,secondary_owner_id,name,type,credit_limit,opening_balance,opening_date)
VALUES ('10000000-0000-4000-a000-000000000802',
  '00000000-0000-4000-a000-000000000801',
  '00000000-0000-4000-a000-000000000802',
  'Decline test bank','bank',0,50,(statement_timestamp() AT TIME ZONE 'Asia/Kolkata')::date);
SELECT is((SELECT status FROM public.account_members WHERE account_id='10000000-0000-4000-a000-000000000802' AND profile_id='00000000-0000-4000-a000-000000000802'),'PENDING','second assignment creates an independent pending invitation');

RESET ROLE;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-a000-000000000802',true);
SET LOCAL ROLE authenticated;
SELECT public.decline_account_invite((SELECT id FROM public.account_members WHERE account_id='10000000-0000-4000-a000-000000000802' AND profile_id='00000000-0000-4000-a000-000000000802'));
SELECT is((SELECT count(*)::integer FROM public.accounts WHERE id='10000000-0000-4000-a000-000000000802'),0,'declined invitee cannot read the account');
SELECT is((SELECT status FROM public.account_members WHERE account_id='10000000-0000-4000-a000-000000000802' AND profile_id='00000000-0000-4000-a000-000000000802'),'DECLINED','decline is persisted');
SELECT throws_ok($$SELECT public.post_ledger_transaction('20000000-0000-4000-a000-000000000802','10000000-0000-4000-a000-000000000802',NULL,1,0,'Declined entry',now())$$,'42501','Account does not belong to the participant','declined invitee cannot transact against the account');

RESET ROLE;
ROLLBACK;
SELECT * FROM finish();
