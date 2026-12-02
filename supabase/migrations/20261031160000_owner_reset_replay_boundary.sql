CREATE TABLE IF NOT EXISTS private.owner_data_resets(owner_id uuid PRIMARY KEY REFERENCES auth.users(id),reset_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS private.retired_ledger_request_ids(owner_id uuid NOT NULL REFERENCES auth.users(id),request_id uuid NOT NULL,PRIMARY KEY(owner_id,request_id));
REVOKE ALL ON private.owner_data_resets,private.retired_ledger_request_ids FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.get_financial_reset_state() RETURNS timestamptz
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,private,public,pg_temp AS $$
 SELECT reset_at FROM private.owner_data_resets WHERE owner_id=private.require_user();
$$;
REVOKE ALL ON FUNCTION public.get_financial_reset_state() FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.get_financial_reset_state() TO authenticated;
CREATE OR REPLACE FUNCTION private.reject_retired_ledger_request() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,public,pg_temp AS $$
BEGIN
 IF NEW.client_request_id IS NOT NULL AND EXISTS(SELECT 1 FROM private.retired_ledger_request_ids WHERE owner_id=NEW.owner_id AND request_id=NEW.client_request_id) THEN
  RAISE EXCEPTION 'This saved entry belongs to data cleared by the account owner' USING ERRCODE='55000';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.reject_retired_ledger_request() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS reject_retired_ledger_request ON public.transactions;
CREATE TRIGGER reject_retired_ledger_request BEFORE INSERT ON public.transactions FOR EACH ROW EXECUTE FUNCTION private.reject_retired_ledger_request();
NOTIFY pgrst,'reload schema';

CREATE OR REPLACE FUNCTION private.reject_retired_parsed_candidate() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private,public,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM private.owner_data_resets WHERE owner_id=NEW.owner_id AND NEW.received_at<reset_at) THEN RETURN NULL; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.reject_retired_parsed_candidate() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS reject_retired_parsed_candidate ON public.parsed_transaction_suggestions;
CREATE TRIGGER reject_retired_parsed_candidate BEFORE INSERT ON public.parsed_transaction_suggestions FOR EACH ROW EXECUTE FUNCTION private.reject_retired_parsed_candidate();
