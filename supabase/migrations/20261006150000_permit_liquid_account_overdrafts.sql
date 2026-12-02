-- Liquid account overdrafts are valid account positions. Preserve the account
-- ownership and opening-date checks in the transaction trigger, along with
-- the separate credit-line limit validator, but remove the historical floor.
CREATE OR REPLACE FUNCTION private.assert_liquid_account_timeline(
  p_owner_id uuid,
  p_account_id uuid,
  p_excluded_transaction_id uuid DEFAULT NULL,
  p_candidate_status text DEFAULT NULL,
  p_candidate_from uuid DEFAULT NULL,
  p_candidate_to uuid DEFAULT NULL,
  p_candidate_amount numeric DEFAULT NULL,
  p_candidate_fee numeric DEFAULT NULL,
  p_candidate_created_at timestamptz DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $$
BEGIN
  -- Retained as a no-op because existing trigger functions call this helper.
  -- Account access and dated opening-position checks run independently.
  RETURN;
END;
$$;

REVOKE ALL ON FUNCTION private.assert_liquid_account_timeline(
  uuid,uuid,uuid,text,uuid,uuid,numeric,numeric,timestamptz
) FROM PUBLIC, anon, authenticated, service_role;
