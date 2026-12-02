BEGIN;
INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES
 ('00000000-0000-4000-a000-000000001601','offset-a@example.invalid','{}'),
 ('00000000-0000-4000-a000-000000001602','offset-b@example.invalid','{}'),
 ('00000000-0000-4000-a000-000000001603','offset-c@example.invalid','{}');
INSERT INTO public.profiles(id) SELECT id FROM auth.users ON CONFLICT DO NOTHING;
INSERT INTO public.contacts(id,owner_id,name) VALUES('50000000-0000-4000-a000-000000001601','00000000-0000-4000-a000-000000001601','Saved person');
INSERT INTO public.accounts(id,owner_id,name,type,opening_balance,opening_date) VALUES('10000000-0000-4000-a000-000000001601','00000000-0000-4000-a000-000000001601','Test bank','bank',1000,'2020-01-01');
INSERT INTO public.obligations(id,owner_id,type,amount,total_amount,status,creditor_profile_id,debtor_profile_id,shadow_contact_id,description) VALUES
 ('20000000-0000-4000-a000-000000001601','00000000-0000-4000-a000-000000001601','lent',300,300,'ACCEPTED','00000000-0000-4000-a000-000000001601',NULL,'50000000-0000-4000-a000-000000001601','Local lent'),
 ('20000000-0000-4000-a000-000000001602','00000000-0000-4000-a000-000000001601','borrowed',500,500,'PENDING',NULL,'00000000-0000-4000-a000-000000001601','50000000-0000-4000-a000-000000001601','Local borrowed'),
 ('20000000-0000-4000-a000-000000001603','00000000-0000-4000-a000-000000001601','lent',400,400,'ACCEPTED','00000000-0000-4000-a000-000000001601','00000000-0000-4000-a000-000000001602',NULL,'Peer lent'),
 ('20000000-0000-4000-a000-000000001604','00000000-0000-4000-a000-000000001602','lent',250,250,'ACCEPTED','00000000-0000-4000-a000-000000001602','00000000-0000-4000-a000-000000001601',NULL,'Peer borrowed');
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-a000-000000001601',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE r uuid; count_before integer; BEGIN
 SELECT count(*) INTO count_before FROM public.transactions;
 r:=public.request_debt_adjustment('60000000-0000-4000-a000-000000001601','contact','50000000-0000-4000-a000-000000001601',300,500);
 IF (SELECT amount FROM public.obligations WHERE id='20000000-0000-4000-a000-000000001601')<>0 OR
    (SELECT amount FROM public.obligations WHERE id='20000000-0000-4000-a000-000000001602')<>200 OR
    (SELECT count(*) FROM public.transactions)<>count_before THEN RAISE EXCEPTION 'Local offset failed or fabricated cash'; END IF;
 IF public.request_debt_adjustment('60000000-0000-4000-a000-000000001601','contact','50000000-0000-4000-a000-000000001601',300,500)<>r THEN RAISE EXCEPTION 'Retry duplicated adjustment'; END IF;
 BEGIN PERFORM public.request_debt_adjustment('60000000-0000-4000-a000-000000001601','contact','50000000-0000-4000-a000-000000001601',301,500);RAISE EXCEPTION 'Changed retry accepted';EXCEPTION WHEN unique_violation THEN NULL;END;
 BEGIN UPDATE public.debt_adjustments SET status='COMPLETED' WHERE id=r;RAISE EXCEPTION 'Direct update allowed';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM private.apply_debt_adjustment(r);RAISE EXCEPTION 'Private mutation exposed';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 PERFORM public.post_ledger_transaction('60000000-0000-4000-a000-000000001610','10000000-0000-4000-a000-000000001601',NULL,50,0,'Repayment sent: saved person',now(),NULL,'50000000-0000-4000-a000-000000001601','20000000-0000-4000-a000-000000001602',NULL);
 IF (SELECT amount FROM public.obligations WHERE id='20000000-0000-4000-a000-000000001602')<>150 THEN RAISE EXCEPTION 'Contact repayment did not reduce debt';END IF;
 r:=public.request_debt_adjustment('60000000-0000-4000-a000-000000001602','profile','00000000-0000-4000-a000-000000001602',400,250);
 IF (SELECT status FROM public.debt_adjustments WHERE id=r)<>'PENDING_APPROVAL' OR (SELECT amount FROM public.obligations WHERE id='20000000-0000-4000-a000-000000001603')<>400 THEN RAISE EXCEPTION 'Registered offset bypassed approval';END IF;
 BEGIN PERFORM public.decide_debt_adjustment(r,true);RAISE EXCEPTION 'Initiator approved self';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-a000-000000001603',true);
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.debt_adjustments) THEN RAISE EXCEPTION 'Adjustment leaked to outsider';END IF;
 BEGIN PERFORM public.request_debt_adjustment(gen_random_uuid(),'contact','50000000-0000-4000-a000-000000001601',1,1);RAISE EXCEPTION 'Other owner contact accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-a000-000000001602',true);
DO $$ DECLARE r uuid; BEGIN
 SELECT id INTO r FROM public.debt_adjustments WHERE client_request_id='60000000-0000-4000-a000-000000001602';
 IF public.decide_debt_adjustment(r,true)<>'COMPLETED' OR public.decide_debt_adjustment(r,true)<>'COMPLETED' THEN RAISE EXCEPTION 'Approval/retry failed';END IF;
 IF (SELECT amount FROM public.obligations WHERE id='20000000-0000-4000-a000-000000001603')<>150 OR (SELECT amount FROM public.obligations WHERE id='20000000-0000-4000-a000-000000001604')<>0 THEN RAISE EXCEPTION 'Opposing shared balances not offset correctly';END IF;
END $$;
RESET ROLE;
-- A newly changed debt makes an awaiting request stale, with no partial application.
INSERT INTO public.obligations(id,owner_id,type,amount,total_amount,status,creditor_profile_id,debtor_profile_id) VALUES('20000000-0000-4000-a000-000000001605','00000000-0000-4000-a000-000000001602','lent',50,50,'ACCEPTED','00000000-0000-4000-a000-000000001602','00000000-0000-4000-a000-000000001601');
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-a000-000000001601',true);
SET LOCAL ROLE authenticated;
SELECT public.request_debt_adjustment('60000000-0000-4000-a000-000000001603','profile','00000000-0000-4000-a000-000000001602',150,50);
RESET ROLE;
UPDATE public.obligations SET amount=149 WHERE id='20000000-0000-4000-a000-000000001603';
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-a000-000000001602',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE r uuid;BEGIN
 SELECT id INTO r FROM public.debt_adjustments WHERE client_request_id='60000000-0000-4000-a000-000000001603';
 IF public.decide_debt_adjustment(r,true)<>'STALE' OR (SELECT amount FROM public.obligations WHERE id='20000000-0000-4000-a000-000000001605')<>50 THEN RAISE EXCEPTION 'Stale request changed balances';END IF;
END $$;
RESET ROLE;
DO $$ BEGIN IF (SELECT count(*) FROM public.transactions WHERE description='Repayment sent: saved person')<>1 THEN RAISE EXCEPTION 'Offset posted cash';END IF; END $$;
RESET ROLE;
INSERT INTO public.settlements(obligation_id,initiator_id,counterparty_profile_id,amount,source_account_id,status)
VALUES('20000000-0000-4000-a000-000000001605','00000000-0000-4000-a000-000000001601','00000000-0000-4000-a000-000000001602',10,'10000000-0000-4000-a000-000000001601','PENDING_APPROVAL');
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-a000-000000001601',true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 BEGIN PERFORM public.request_debt_adjustment(gen_random_uuid(),'profile','00000000-0000-4000-a000-000000001602',149,50);RAISE EXCEPTION 'Pending repayment was offset';EXCEPTION WHEN invalid_parameter_value THEN NULL;END;
 IF (SELECT amount FROM public.obligations WHERE id='20000000-0000-4000-a000-000000001605')<>50 THEN RAISE EXCEPTION 'Pending-payment rejection changed debt';END IF;
END $$;
SET LOCAL ROLE anon;
DO $$ BEGIN
 BEGIN PERFORM public.request_debt_adjustment(gen_random_uuid(),'contact','50000000-0000-4000-a000-000000001601',1,1);RAISE EXCEPTION 'Anonymous offset allowed';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $$;
ROLLBACK;
