BEGIN;
SELECT plan(1);
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-a000-000000000071',true);
INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES
 ('00000000-0000-4000-a000-000000000071','refs-owner@example.invalid','{}'),
 ('00000000-0000-4000-a000-000000000072','refs-peer@example.invalid','{}'),
 ('00000000-0000-4000-a000-000000000073','refs-other@example.invalid','{}');
INSERT INTO public.profiles(id,full_name) SELECT id,'Reference fixture' FROM auth.users WHERE email LIKE 'refs-%@example.invalid' ON CONFLICT (id) DO NOTHING;
INSERT INTO public.accounts(id,owner_id,name,type) VALUES ('10000000-0000-4000-a000-000000000071','00000000-0000-4000-a000-000000000071','Reference test bank','bank');
INSERT INTO public.transactions(owner_id,initiator_profile_id,to_account_id,amount,status) VALUES
 ('00000000-0000-4000-a000-000000000071','00000000-0000-4000-a000-000000000071','10000000-0000-4000-a000-000000000071',1000,'COMPLETED');
INSERT INTO public.contacts(id,owner_id,name) VALUES
 ('20000000-0000-4000-a000-000000000071','00000000-0000-4000-a000-000000000071','Owned reference'),
 ('20000000-0000-4000-a000-000000000072','00000000-0000-4000-a000-000000000073','Other owner contact');
SET LOCAL ROLE authenticated;
DO $$
DECLARE
 a uuid := '10000000-0000-4000-a000-000000000071';
 r uuid := '30000000-0000-4000-a000-000000000071';
 posted_at timestamptz := now();
 tags jsonb := '[{"kind":"profile","id":"00000000-0000-4000-a000-000000000072"},{"kind":"contact","id":"20000000-0000-4000-a000-000000000071"},{"kind":"new","name":"New reference"}]';
 tx uuid; replay uuid; corrected uuid; before_debts bigint; before_settlements bigint;
BEGIN
 SELECT count(*) INTO before_debts FROM public.obligations;
 SELECT count(*) INTO before_settlements FROM public.settlements;
 tx := public.post_ledger_transaction_with_references(r,a,NULL,100,0,'Reference-only expense',posted_at,tags);
 replay := public.post_ledger_transaction_with_references(r,a,NULL,100,0,'Reference-only expense',posted_at,
   '[{"kind":"new","name":"New reference"},{"kind":"contact","id":"20000000-0000-4000-a000-000000000071"},{"kind":"profile","id":"00000000-0000-4000-a000-000000000072"}]');
 IF tx IS DISTINCT FROM replay THEN RAISE EXCEPTION 'Reference replay duplicated transaction'; END IF;
 IF (SELECT count(*) FROM public.transactions WHERE client_request_id=r) <> 1 THEN RAISE EXCEPTION 'Duplicate financial entry'; END IF;
 IF (SELECT count(*) FROM public.list_transaction_reference_tags() WHERE transaction_id=tx) <> 3 THEN RAISE EXCEPTION 'Missing reference tags'; END IF;
 IF (SELECT count(*) FROM public.contacts WHERE name='New reference') <> 1 THEN RAISE EXCEPTION 'Duplicate new contact'; END IF;
 IF EXISTS (SELECT 1 FROM public.transactions WHERE id=tx AND (tagged_profile_id IS NOT NULL OR contact_id IS NOT NULL)) THEN RAISE EXCEPTION 'Reference leaked into legacy financial counterparty'; END IF;
 IF (SELECT count(*) FROM public.obligations) <> before_debts OR (SELECT count(*) FROM public.settlements) <> before_settlements THEN RAISE EXCEPTION 'References created a debt or settlement'; END IF;
 BEGIN
   PERFORM public.post_ledger_transaction_with_references(r,a,NULL,100,0,'Reference-only expense',posted_at,'[{"kind":"new","name":"Changed tags"}]');
   RAISE EXCEPTION 'Changed reference replay accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
   PERFORM public.post_ledger_transaction_with_references(r,a,NULL,101,0,'Reference-only expense',posted_at,tags);
   RAISE EXCEPTION 'Changed financial replay accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
   PERFORM public.post_ledger_transaction_with_references(gen_random_uuid(),a,NULL,10,0,'Invalid owner contact',posted_at,'[{"kind":"new","name":"Must roll back"},{"kind":"contact","id":"20000000-0000-4000-a000-000000000072"}]');
   RAISE EXCEPTION 'Foreign contact accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF EXISTS (SELECT 1 FROM public.contacts WHERE name='Must roll back') OR EXISTS (SELECT 1 FROM public.transactions WHERE description='Invalid owner contact') THEN RAISE EXCEPTION 'Partial reference save'; END IF;
 BEGIN
   INSERT INTO public.transaction_reference_tags(transaction_id,owner_id,profile_id) VALUES(tx,auth.uid(),'00000000-0000-4000-a000-000000000073');
   RAISE EXCEPTION 'Direct reference write allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 -- Merging a contact retains references and immutable retry metadata.
 PERFORM public.merge_shadow_contact('20000000-0000-4000-a000-000000000071','00000000-0000-4000-a000-000000000072');
 IF (SELECT count(*) FROM public.list_transaction_reference_tags() WHERE transaction_id=tx) <> 2 THEN RAISE EXCEPTION 'Merge lost or duplicated the profile reference'; END IF;
 replay := public.post_ledger_transaction_with_references(r,a,NULL,100,0,'Reference-only expense',posted_at,tags);
 IF replay IS DISTINCT FROM tx THEN RAISE EXCEPTION 'Merge broke retry'; END IF;
 corrected := public.correct_ledger_transaction(gen_random_uuid(),tx,90,'Corrected reference expense',posted_at,'Synthetic correction');
 IF (SELECT count(*) FROM public.list_transaction_reference_tags() WHERE transaction_id=corrected) <> 2 THEN RAISE EXCEPTION 'Correction lost references'; END IF;
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-a000-000000000072',true);
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.list_transaction_reference_tags()) OR EXISTS(SELECT 1 FROM public.transaction_reference_tags) THEN RAISE EXCEPTION 'Tagged profile gained reference access'; END IF;
 IF EXISTS(SELECT 1 FROM public.transactions WHERE description='Reference-only expense') THEN RAISE EXCEPTION 'Tagged profile gained transaction access'; END IF;
END $$;
RESET ROLE;
SELECT pass('Reference tags are atomic, owner-scoped, idempotent and create no debts');
SELECT * FROM finish();
ROLLBACK;
