-- Run peer acceptance writes through narrowly scoped SECURITY DEFINER wrappers.
-- The underlying private functions still validate auth.uid(), participants,
-- account ownership, pending state, and idempotent completion.
CREATE OR REPLACE FUNCTION public.accept_p2p_request(
  p_obligation_id uuid,
  p_receiver_user_id uuid,
  p_receiver_account_id uuid
) RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $$
  SELECT private.accept_p2p_request(
    p_obligation_id, p_receiver_user_id, p_receiver_account_id
  );
$$;

REVOKE ALL ON FUNCTION public.accept_p2p_request(uuid,uuid,uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_p2p_request(uuid,uuid,uuid)
  TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.accept_settlement(
  p_settlement_id uuid,
  p_destination_account_id uuid,
  p_receiver_user_id uuid
) RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $$
  SELECT private.accept_settlement(
    p_settlement_id, p_destination_account_id, p_receiver_user_id
  );
$$;

REVOKE ALL ON FUNCTION public.accept_settlement(uuid,uuid,uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_settlement(uuid,uuid,uuid)
  TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
