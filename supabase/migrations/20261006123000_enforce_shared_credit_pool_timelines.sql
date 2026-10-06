CREATE OR REPLACE FUNCTION private.validate_account_credit_group()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog,public,private,pg_temp AS $$
DECLARE v_owner uuid; v_limit numeric;
BEGIN
  IF NEW.credit_limit_group_id IS NULL THEN RETURN NEW; END IF;
  SELECT owner_id,credit_limit INTO v_owner,v_limit FROM public.shared_credit_limit_groups WHERE id=NEW.credit_limit_group_id;
  IF NOT FOUND OR v_owner IS DISTINCT FROM NEW.owner_id OR NEW.type NOT IN ('credit','credit_card','pay_later') THEN
    RAISE EXCEPTION 'Shared credit pool must belong to the account owner and a credit-line account' USING ERRCODE='42501';
  END IF;
  NEW.credit_limit := v_limit;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.validate_account_credit_group() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS validate_account_credit_group ON public.accounts;
CREATE TRIGGER validate_account_credit_group BEFORE INSERT OR UPDATE OF credit_limit_group_id,owner_id,type
ON public.accounts FOR EACH ROW EXECUTE FUNCTION private.validate_account_credit_group();

CREATE OR REPLACE FUNCTION private.assert_account_credit_timeline(
  p_account_id uuid,
  p_excluded_transaction_id uuid DEFAULT NULL,
  p_candidate_status text DEFAULT NULL,
  p_candidate_from uuid DEFAULT NULL,
  p_candidate_to uuid DEFAULT NULL,
  p_candidate_amount numeric DEFAULT NULL,
  p_candidate_fee numeric DEFAULT NULL,
  p_candidate_created_at timestamptz DEFAULT NULL
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog,public,private,pg_temp AS $$
DECLARE
  v_group uuid; v_type text; v_limit numeric; v_opening numeric; v_account_ids uuid[];
  v_minimum numeric;
BEGIN
  SELECT credit_limit_group_id,type INTO v_group,v_type FROM public.accounts WHERE id=p_account_id FOR UPDATE;
  IF NOT FOUND OR v_type NOT IN ('credit','credit_card','pay_later') THEN RETURN; END IF;
  IF v_group IS NULL THEN
    SELECT ARRAY[p_account_id],credit_limit,opening_balance
      INTO v_account_ids,v_limit,v_opening FROM public.accounts WHERE id=p_account_id;
  ELSE
    -- Lock member rows separately; PostgreSQL does not allow FOR UPDATE on
    -- aggregate queries. The ordered lock also serializes competing charges.
    PERFORM id FROM public.accounts WHERE credit_limit_group_id=v_group ORDER BY id FOR UPDATE;
    SELECT array_agg(id ORDER BY id), sum(opening_balance)
      INTO v_account_ids,v_opening FROM public.accounts WHERE credit_limit_group_id=v_group;
    SELECT credit_limit INTO v_limit FROM public.shared_credit_limit_groups WHERE id=v_group FOR UPDATE;
  END IF;

  WITH events AS (
    SELECT t.created_at AS occurred_at,
      sum(CASE WHEN t.to_account_id=ANY(v_account_ids) THEN t.amount ELSE 0 END
        - CASE WHEN t.from_account_id=ANY(v_account_ids) THEN t.amount+COALESCE(t.fee_amount,0) ELSE 0 END) AS delta
    FROM public.transactions t
    WHERE t.status='COMPLETED' AND t.id IS DISTINCT FROM p_excluded_transaction_id
      AND (t.from_account_id=ANY(v_account_ids) OR t.to_account_id=ANY(v_account_ids))
      AND EXISTS (
        SELECT 1 FROM public.accounts a
         WHERE (a.id=t.from_account_id OR a.id=t.to_account_id)
           AND a.id=ANY(v_account_ids)
           AND (t.created_at AT TIME ZONE 'Asia/Kolkata')::date>=a.opening_date
      )
    GROUP BY t.created_at
    UNION ALL
    SELECT p_candidate_created_at,
      sum(CASE WHEN p_candidate_to=ANY(v_account_ids) THEN p_candidate_amount ELSE 0 END
        - CASE WHEN p_candidate_from=ANY(v_account_ids) THEN p_candidate_amount+COALESCE(p_candidate_fee,0) ELSE 0 END)
    WHERE p_candidate_status='COMPLETED'
      AND (p_candidate_from=ANY(v_account_ids) OR p_candidate_to=ANY(v_account_ids))
      AND NOT EXISTS (SELECT 1 FROM public.accounts a WHERE a.id=ANY(v_account_ids)
        AND (a.id=p_candidate_from OR a.id=p_candidate_to)
        AND (p_candidate_created_at AT TIME ZONE 'Asia/Kolkata')::date<a.opening_date)
  ), moments AS (
    SELECT occurred_at,delta<0 AS charge,sum(delta) AS delta
      FROM events GROUP BY occurred_at,(delta<0)
  ), running AS (
    SELECT v_opening+sum(delta) OVER (ORDER BY occurred_at,charge DESC ROWS UNBOUNDED PRECEDING) AS balance
      FROM moments
  )
  SELECT min(balance) INTO v_minimum FROM running;
  IF COALESCE(v_minimum,v_opening)<-v_limit THEN
    RAISE EXCEPTION 'Transaction would exceed the account credit pool at that date' USING ERRCODE='22023';
  END IF;
END $$;
REVOKE ALL ON FUNCTION private.assert_account_credit_timeline(uuid,uuid,text,uuid,uuid,numeric,numeric,timestamptz)
  FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.validate_account_credit_timeline()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog,public,private,pg_temp AS $$
DECLARE v_ids uuid[]; v_status text; v_from uuid; v_to uuid; v_amount numeric; v_fee numeric; v_date timestamptz; v_excluded uuid; v_id uuid;
BEGIN
  IF TG_OP='INSERT' THEN
    v_ids:=ARRAY[NEW.from_account_id,NEW.to_account_id]::uuid[];
    v_status:=NEW.status; v_from:=NEW.from_account_id; v_to:=NEW.to_account_id; v_amount:=NEW.amount; v_fee:=NEW.fee_amount; v_date:=NEW.created_at;
  ELSIF TG_OP='UPDATE' THEN
    v_ids:=ARRAY[OLD.from_account_id,OLD.to_account_id,NEW.from_account_id,NEW.to_account_id]::uuid[];
    v_excluded:=OLD.id; v_status:=NEW.status; v_from:=NEW.from_account_id; v_to:=NEW.to_account_id; v_amount:=NEW.amount; v_fee:=NEW.fee_amount; v_date:=NEW.created_at;
  ELSE
    v_ids:=ARRAY[OLD.from_account_id,OLD.to_account_id]::uuid[]; v_excluded:=OLD.id;
  END IF;
  FOR v_id IN SELECT DISTINCT x FROM unnest(v_ids) AS x WHERE x IS NOT NULL LOOP
    PERFORM private.assert_account_credit_timeline(v_id,v_excluded,v_status,v_from,v_to,v_amount,v_fee,v_date);
  END LOOP;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.validate_account_credit_timeline() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS zz_validate_account_credit_timeline ON public.transactions;
CREATE TRIGGER zz_validate_account_credit_timeline BEFORE INSERT OR UPDATE OR DELETE ON public.transactions
FOR EACH ROW EXECUTE FUNCTION private.validate_account_credit_timeline();

CREATE OR REPLACE FUNCTION private.validate_shared_credit_limit_update()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog,public,private,pg_temp AS $$
DECLARE v_id uuid;
BEGIN
  IF NEW.credit_limit IS DISTINCT FROM OLD.credit_limit THEN
    FOR v_id IN SELECT id FROM public.accounts WHERE credit_limit_group_id=NEW.id ORDER BY id LOOP
      PERFORM private.assert_account_credit_timeline(v_id);
    END LOOP;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.validate_shared_credit_limit_update() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS validate_shared_credit_limit_update ON public.shared_credit_limit_groups;
CREATE CONSTRAINT TRIGGER validate_shared_credit_limit_update AFTER UPDATE OF credit_limit ON public.shared_credit_limit_groups
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.validate_shared_credit_limit_update();
