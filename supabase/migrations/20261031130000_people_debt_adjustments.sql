-- Debt offsets are auditable non-cash adjustments. Registered people must approve.
CREATE TABLE IF NOT EXISTS public.debt_adjustments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 initiator_id uuid NOT NULL REFERENCES public.profiles(id),
 counterparty_profile_id uuid REFERENCES public.profiles(id),
 contact_id uuid REFERENCES public.contacts(id),
 client_request_id uuid NOT NULL,
 lent_before numeric(18,2) NOT NULL CHECK(lent_before>0),
 borrowed_before numeric(18,2) NOT NULL CHECK(borrowed_before>0),
 offset_amount numeric(18,2) NOT NULL CHECK(offset_amount>0),
 entries jsonb NOT NULL,
 status text NOT NULL CHECK(status IN ('PENDING_APPROVAL','COMPLETED','DECLINED','STALE')),
 created_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz,
 CHECK ((contact_id IS NULL) <> (counterparty_profile_id IS NULL)),
 CHECK (counterparty_profile_id IS DISTINCT FROM initiator_id),
 UNIQUE(initiator_id,client_request_id)
);
CREATE INDEX IF NOT EXISTS debt_adjustments_peer_status ON public.debt_adjustments(counterparty_profile_id,status,created_at);
CREATE INDEX IF NOT EXISTS debt_adjustments_initiator ON public.debt_adjustments(initiator_id,created_at);
CREATE INDEX IF NOT EXISTS debt_adjustments_contact ON public.debt_adjustments(contact_id,created_at);
ALTER TABLE public.debt_adjustments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS debt_adjustment_participants ON public.debt_adjustments;
CREATE POLICY debt_adjustment_participants ON public.debt_adjustments FOR SELECT TO authenticated
 USING(auth.uid()=initiator_id OR auth.uid()=counterparty_profile_id);
REVOKE ALL ON public.debt_adjustments FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.debt_adjustments TO authenticated;

CREATE OR REPLACE FUNCTION private.apply_debt_adjustment(p_id uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private,pg_temp AS $$
DECLARE v public.debt_adjustments%ROWTYPE; e jsonb; o public.obligations%ROWTYPE;
BEGIN
 SELECT * INTO STRICT v FROM public.debt_adjustments WHERE id=p_id FOR UPDATE;
 IF v.status='COMPLETED' THEN RETURN v.status; END IF;
 IF v.status<>'PENDING_APPROVAL' THEN RAISE EXCEPTION 'Adjustment is not pending' USING ERRCODE='22023'; END IF;
 -- All locks are acquired before any balance is changed, in the same UUID order.
 PERFORM id FROM public.obligations WHERE id IN(SELECT (value->>'id')::uuid FROM jsonb_array_elements(v.entries)) ORDER BY id FOR UPDATE;
 FOR e IN SELECT value FROM jsonb_array_elements(v.entries) LOOP
  SELECT * INTO o FROM public.obligations WHERE id=(e->>'id')::uuid;
  IF NOT FOUND OR o.amount IS DISTINCT FROM (e->>'before')::numeric OR o.status NOT IN('PENDING','ACCEPTED','ACTIVE')
     OR EXISTS(SELECT 1 FROM public.settlements WHERE obligation_id=o.id AND status='PENDING_APPROVAL') THEN
   UPDATE public.debt_adjustments SET status='STALE' WHERE id=p_id;
   RETURN 'STALE';
  END IF;
 END LOOP;
 FOR e IN SELECT value FROM jsonb_array_elements(v.entries) LOOP
  UPDATE public.obligations SET amount=amount-(e->>'amount')::numeric,
    status=CASE WHEN amount-(e->>'amount')::numeric=0 THEN 'SETTLED' ELSE status END WHERE id=(e->>'id')::uuid;
 END LOOP;
 UPDATE public.debt_adjustments SET status='COMPLETED',completed_at=now() WHERE id=p_id;
 RETURN 'COMPLETED';
END $$;
REVOKE ALL ON FUNCTION private.apply_debt_adjustment(uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.request_debt_adjustment(
 p_request_id uuid,p_kind text,p_person_id uuid,p_expected_lent numeric,p_expected_borrowed numeric
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private,pg_temp AS $$
DECLARE u uuid:=private.require_user(); o public.obligations%ROWTYPE; previous public.debt_adjustments%ROWTYPE;
 lent numeric:=0; borrowed numeric:=0; offset_value numeric; left_lent numeric; left_borrowed numeric;
 entries jsonb:='[]'; take numeric; owed boolean; result_id uuid;
BEGIN
 IF p_request_id IS NULL OR p_person_id IS NULL OR p_kind NOT IN('contact','profile') THEN
  RAISE EXCEPTION 'Choose a person and request ID' USING ERRCODE='22023'; END IF;
 PERFORM private.require_counterparty(u,CASE WHEN p_kind='profile' THEN p_person_id END,CASE WHEN p_kind='contact' THEN p_person_id END);
 PERFORM pg_advisory_xact_lock(hashtextextended(CASE WHEN p_kind='contact' THEN u::text||':contact:'||p_person_id::text ELSE least(u,p_person_id)::text||':profile:'||greatest(u,p_person_id)::text END,0));
 SELECT * INTO previous FROM public.debt_adjustments WHERE initiator_id=u AND client_request_id=p_request_id;
 IF FOUND THEN
  IF previous.contact_id IS DISTINCT FROM (CASE WHEN p_kind='contact' THEN p_person_id END)
   OR previous.counterparty_profile_id IS DISTINCT FROM (CASE WHEN p_kind='profile' THEN p_person_id END)
   OR previous.lent_before IS DISTINCT FROM p_expected_lent OR previous.borrowed_before IS DISTINCT FROM p_expected_borrowed THEN
   RAISE EXCEPTION 'Request ID was used for different adjustment data' USING ERRCODE='23505'; END IF;
  RETURN previous.id;
 END IF;
 IF EXISTS(SELECT 1 FROM public.debt_adjustments a WHERE a.status='PENDING_APPROVAL' AND
  ((p_kind='contact' AND a.initiator_id=u AND a.contact_id=p_person_id) OR
   (p_kind='profile' AND ((a.initiator_id=u AND a.counterparty_profile_id=p_person_id) OR (a.initiator_id=p_person_id AND a.counterparty_profile_id=u))))) THEN
  RAISE EXCEPTION 'An adjustment is already awaiting approval for this person' USING ERRCODE='22023'; END IF;
 -- Lock the full outstanding set, never a client-supplied list of balances.
 FOR o IN SELECT * FROM public.obligations WHERE amount>0 AND status IN('PENDING','ACCEPTED','ACTIVE') AND
  ((p_kind='contact' AND owner_id=u AND coalesce(shadow_contact_id,contact_id)=p_person_id) OR
   (p_kind='profile' AND shadow_contact_id IS NULL AND contact_id IS NULL AND
    ((creditor_profile_id=u AND debtor_profile_id=p_person_id) OR (debtor_profile_id=u AND creditor_profile_id=p_person_id)))) ORDER BY id FOR UPDATE LOOP
  IF EXISTS(SELECT 1 FROM public.settlements WHERE obligation_id=o.id AND status='PENDING_APPROVAL') THEN
   RAISE EXCEPTION 'Resolve pending payment requests before adjusting these debts' USING ERRCODE='22023'; END IF;
  owed:=CASE WHEN p_kind='contact' THEN o.type='lent' ELSE o.creditor_profile_id=u END;
  IF owed THEN lent:=lent+o.amount; ELSE borrowed:=borrowed+o.amount; END IF;
 END LOOP;
 IF lent<=0 OR borrowed<=0 THEN RAISE EXCEPTION 'Both lent and borrowed balances are needed to offset' USING ERRCODE='22023'; END IF;
 IF lent IS DISTINCT FROM p_expected_lent OR borrowed IS DISTINCT FROM p_expected_borrowed THEN
  RAISE EXCEPTION 'Balances changed. Refresh this person and review the adjustment again' USING ERRCODE='22023'; END IF;
 offset_value:=least(lent,borrowed);left_lent:=offset_value;left_borrowed:=offset_value;
 FOR o IN SELECT * FROM public.obligations WHERE amount>0 AND status IN('PENDING','ACCEPTED','ACTIVE') AND
  ((p_kind='contact' AND owner_id=u AND coalesce(shadow_contact_id,contact_id)=p_person_id) OR
   (p_kind='profile' AND shadow_contact_id IS NULL AND contact_id IS NULL AND
    ((creditor_profile_id=u AND debtor_profile_id=p_person_id) OR (debtor_profile_id=u AND creditor_profile_id=p_person_id)))) ORDER BY created_at,id LOOP
  owed:=CASE WHEN p_kind='contact' THEN o.type='lent' ELSE o.creditor_profile_id=u END;
  take:=least(o.amount,CASE WHEN owed THEN left_lent ELSE left_borrowed END);
  IF take>0 THEN entries:=entries||jsonb_build_array(jsonb_build_object('id',o.id,'before',o.amount,'amount',take,'direction',CASE WHEN owed THEN 'lent' ELSE 'borrowed' END,'description',coalesce(o.description,o.reason,'Debt'))); END IF;
  IF owed THEN left_lent:=left_lent-take; ELSE left_borrowed:=left_borrowed-take; END IF;
 END LOOP;
 INSERT INTO public.debt_adjustments(initiator_id,counterparty_profile_id,contact_id,client_request_id,lent_before,borrowed_before,offset_amount,entries,status)
 VALUES(u,CASE WHEN p_kind='profile' THEN p_person_id END,CASE WHEN p_kind='contact' THEN p_person_id END,p_request_id,lent,borrowed,offset_value,entries,'PENDING_APPROVAL') RETURNING id INTO result_id;
 IF p_kind='contact' THEN PERFORM private.apply_debt_adjustment(result_id); END IF;
 RETURN result_id;
END $$;
REVOKE ALL ON FUNCTION public.request_debt_adjustment(uuid,text,uuid,numeric,numeric) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.request_debt_adjustment(uuid,text,uuid,numeric,numeric) TO authenticated;

CREATE OR REPLACE FUNCTION public.decide_debt_adjustment(p_adjustment_id uuid,p_accept boolean) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private,pg_temp AS $$
DECLARE u uuid:=private.require_user(); v public.debt_adjustments%ROWTYPE;
BEGIN
 SELECT * INTO v FROM public.debt_adjustments WHERE id=p_adjustment_id AND counterparty_profile_id=u;
 IF NOT FOUND THEN RAISE EXCEPTION 'Adjustment is not available to you' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(least(u,v.initiator_id)::text||':profile:'||greatest(u,v.initiator_id)::text,0));
 SELECT * INTO v FROM public.debt_adjustments WHERE id=p_adjustment_id FOR UPDATE;
 IF v.status<>'PENDING_APPROVAL' THEN RETURN v.status; END IF;
 IF p_accept IS NULL THEN RAISE EXCEPTION 'Choose accept or decline' USING ERRCODE='22023'; END IF;
 IF NOT p_accept THEN UPDATE public.debt_adjustments SET status='DECLINED' WHERE id=v.id;RETURN 'DECLINED'; END IF;
 RETURN private.apply_debt_adjustment(v.id);
END $$;
REVOKE ALL ON FUNCTION public.decide_debt_adjustment(uuid,boolean) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.decide_debt_adjustment(uuid,boolean) TO authenticated;
NOTIFY pgrst,'reload schema';
