ALTER TABLE public.savings_vaults
  ADD COLUMN balance_mode text NOT NULL DEFAULT 'reserved'
    CHECK (balance_mode IN ('reserved', 'separate')),
  ADD COLUMN opening_balance numeric(14,2) NOT NULL DEFAULT 0
    CHECK (opening_balance >= 0),
  ADD COLUMN opening_date date;

CREATE OR REPLACE FUNCTION public.guard_savings_vault_balance()
RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.current_balance <> 0 THEN
      RAISE EXCEPTION 'Withdraw the remaining vault balance before deleting it.' USING ERRCODE = '22023';
    END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF (NEW.current_balance <> 0 OR NEW.opening_balance <> 0 OR NEW.balance_mode <> 'reserved' OR NEW.opening_date IS NOT NULL)
       AND current_setting('rr.allow_vault_balance_update', true) IS DISTINCT FROM 'on' THEN
      RAISE EXCEPTION 'Create an opening balance through the vault creation form.' USING ERRCODE = '42501';
    END IF;
  ELSE
    IF ROW(NEW.user_id, NEW.balance_mode, NEW.opening_balance, NEW.opening_date)
       IS DISTINCT FROM ROW(OLD.user_id, OLD.balance_mode, OLD.opening_balance, OLD.opening_date) THEN
      RAISE EXCEPTION 'Vault ownership, funding basis and opening position cannot be changed.' USING ERRCODE = '42501';
    END IF;
    IF NEW.current_balance IS DISTINCT FROM OLD.current_balance
       AND current_setting('rr.allow_vault_balance_update', true) IS DISTINCT FROM 'on' THEN
      RAISE EXCEPTION 'Vault balances must be changed through a contribution or withdrawal.' USING ERRCODE = '42501';
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$function$;

CREATE TRIGGER savings_vault_nonempty_delete_guard BEFORE DELETE ON public.savings_vaults
FOR EACH ROW EXECUTE FUNCTION public.guard_savings_vault_balance();

CREATE FUNCTION public.create_savings_vault(
  p_vault_id uuid, p_name text, p_balance_mode text, p_opening_balance numeric,
  p_opening_date date, p_target_amount numeric, p_target_date date,
  p_color text, p_icon text, p_exclude_from_liquidity boolean
) RETURNS public.savings_vaults
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_owner uuid := auth.uid();
  v_vault public.savings_vaults%ROWTYPE;
  v_previous_guard text := current_setting('rr.allow_vault_balance_update', true);
BEGIN
  IF v_owner IS NULL THEN RAISE EXCEPTION 'Sign in to create a savings vault.' USING ERRCODE = '42501'; END IF;
  IF p_vault_id IS NULL OR p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 80
     OR p_balance_mode IS NULL OR p_balance_mode NOT IN ('reserved', 'separate')
     OR p_opening_balance IS NULL OR p_opening_balance < 0 OR p_opening_balance > 9999999999.99
     OR p_opening_balance <> round(p_opening_balance, 2)
     OR p_opening_date IS NULL OR p_opening_date > (statement_timestamp() AT TIME ZONE 'Asia/Kolkata')::date
     OR p_target_amount IS NULL OR p_target_amount < 0 OR p_target_amount > 9999999999.99
     OR p_target_amount <> round(p_target_amount, 2)
     OR (p_target_date IS NOT NULL AND p_target_amount <= 0)
     OR p_color IS NULL OR p_color NOT IN ('emerald','indigo','amber','rose','cyan','violet')
     OR p_icon IS NULL OR p_icon NOT IN ('vault','home','travel','health','security','gift')
     OR p_exclude_from_liquidity IS NULL THEN
    RAISE EXCEPTION 'Enter a valid vault name, opening amount, date and savings target.' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_vault_id::text, 0));
  SELECT * INTO v_vault FROM public.savings_vaults WHERE id = p_vault_id FOR UPDATE;
  IF FOUND THEN
    IF v_vault.user_id <> v_owner THEN RAISE EXCEPTION 'This vault request is unavailable.' USING ERRCODE = '42501'; END IF;
    IF ROW(v_vault.name,v_vault.balance_mode,v_vault.opening_balance,v_vault.opening_date,v_vault.target_amount,v_vault.target_date,v_vault.color,v_vault.icon,v_vault.exclude_from_liquidity)
       IS DISTINCT FROM ROW(btrim(p_name),p_balance_mode,p_opening_balance,p_opening_date,p_target_amount,p_target_date,p_color,p_icon,p_exclude_from_liquidity) THEN
      RAISE EXCEPTION 'This request was already used to create a different vault.' USING ERRCODE = '22023';
    END IF;
    RETURN v_vault;
  END IF;
  PERFORM set_config('rr.allow_vault_balance_update', 'on', true);
  INSERT INTO public.savings_vaults(id,user_id,name,balance_mode,opening_balance,opening_date,current_balance,target_amount,target_date,color,icon,exclude_from_liquidity)
    VALUES(p_vault_id,v_owner,btrim(p_name),p_balance_mode,p_opening_balance,p_opening_date,p_opening_balance,p_target_amount,p_target_date,p_color,p_icon,p_exclude_from_liquidity)
    RETURNING * INTO v_vault;
  PERFORM set_config('rr.allow_vault_balance_update', COALESCE(v_previous_guard,'off'), true);
  RETURN v_vault;
EXCEPTION WHEN OTHERS THEN
  PERFORM set_config('rr.allow_vault_balance_update', COALESCE(v_previous_guard,'off'), true);
  RAISE;
END;
$function$;
REVOKE ALL ON FUNCTION public.create_savings_vault(uuid,text,text,numeric,date,numeric,date,text,text,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_savings_vault(uuid,text,text,numeric,date,numeric,date,text,text,boolean) TO authenticated;

ALTER TABLE public.transactions DROP CONSTRAINT transactions_accounts_valid;
ALTER TABLE public.transactions ADD CONSTRAINT transactions_accounts_valid CHECK (
  (savings_vault_movement_id IS NULL AND (from_account_id IS NOT NULL OR to_account_id IS NOT NULL)
   OR savings_vault_movement_id IS NOT NULL AND (from_account_id IS NULL OR to_account_id IS NULL))
  AND (from_account_id IS NULL OR to_account_id IS NULL OR from_account_id <> to_account_id)
);

CREATE FUNCTION private.validate_vault_ledger_position()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $function$
DECLARE
  v_movement public.savings_vault_movements%ROWTYPE;
  v_mode text;
  v_owner uuid;
BEGIN
  IF TG_OP <> 'INSERT' AND OLD.savings_vault_movement_id IS NOT NULL THEN
    RAISE EXCEPTION 'Vault history is immutable. Record another vault movement instead.' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  IF NEW.savings_vault_movement_id IS NULL THEN RETURN NEW; END IF;
  IF TG_OP <> 'INSERT' OR current_setting('rr.vault_movement_write', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'Use the vault transfer form for vault movements.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_movement FROM public.savings_vault_movements WHERE id = NEW.savings_vault_movement_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Vault movement is unavailable.' USING ERRCODE = '42501'; END IF;
  SELECT balance_mode,user_id INTO v_mode,v_owner FROM public.savings_vaults WHERE id = v_movement.vault_id;
  IF v_owner IS DISTINCT FROM auth.uid() OR NEW.owner_id IS DISTINCT FROM v_owner
     OR NEW.initiator_profile_id IS DISTINCT FROM v_owner OR NEW.id <> v_movement.transaction_id
     OR NEW.amount <> v_movement.amount OR COALESCE(NEW.fee_amount,0) <> 0 OR NEW.status <> 'COMPLETED'
     OR NEW.contact_id IS NOT NULL OR NEW.tagged_profile_id IS NOT NULL OR NEW.category_id IS NOT NULL THEN
    RAISE EXCEPTION 'Vault ledger entry does not match its movement.' USING ERRCODE = '42501';
  END IF;
  IF v_mode = 'reserved' THEN
    IF NEW.from_account_id IS NOT NULL OR NEW.to_account_id IS NOT NULL THEN
      RAISE EXCEPTION 'Reserved funds remain in the existing account.' USING ERRCODE = '22023';
    END IF;
  ELSIF v_movement.direction = 'contribution' THEN
    IF NEW.from_account_id IS DISTINCT FROM v_movement.account_id OR NEW.to_account_id IS NOT NULL THEN
      RAISE EXCEPTION 'A separate vault contribution must debit its selected account.' USING ERRCODE = '22023';
    END IF;
  ELSE
    IF NEW.to_account_id IS DISTINCT FROM v_movement.account_id OR NEW.from_account_id IS NOT NULL THEN
      RAISE EXCEPTION 'A separate vault withdrawal must credit its selected account.' USING ERRCODE = '22023';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.validate_vault_ledger_position() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER validate_vault_ledger_position BEFORE INSERT OR UPDATE OR DELETE ON public.transactions
FOR EACH ROW EXECUTE FUNCTION private.validate_vault_ledger_position();

CREATE OR REPLACE FUNCTION public.adjust_savings_vault_balance(p_vault_id uuid, p_account_id uuid, p_amount numeric, p_direction text, p_request_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_vault public.savings_vaults%rowtype;
  v_account public.accounts%rowtype;
  v_transaction_id uuid;
  v_movement_id uuid := gen_random_uuid();
  v_existing public.savings_vault_movements%rowtype;
  v_description text;
  v_ledger_guard text := current_setting('rr.vault_movement_write', true);
  v_balance_guard text := current_setting('rr.allow_vault_balance_update', true);
begin
  if v_user_id is null then
    raise exception 'Sign in to update a savings vault.' using errcode = '42501';
  end if;
  if p_request_id is null or p_amount is null or p_amount <= 0 or p_amount > 999999999999.99 or p_amount <> round(p_amount,2) then
    raise exception 'Enter a valid positive amount and retry.' using errcode = '22023';
  end if;
  if p_direction is null or p_direction not in ('contribution', 'withdrawal') then
    raise exception 'Choose a contribution or withdrawal.' using errcode = '22023';
  end if;

  select movement.* into v_existing
    from public.savings_vault_movements movement
    join public.savings_vaults vault on vault.id = movement.vault_id
    where movement.request_id = p_request_id and vault.user_id = v_user_id;
  if found then
    if v_existing.vault_id <> p_vault_id or v_existing.account_id <> p_account_id
       or v_existing.amount <> p_amount or v_existing.direction <> p_direction then
      raise exception 'This request id was already used for a different vault movement.' using errcode = '22023';
    end if;
    return v_existing.transaction_id;
  end if;

  select * into v_vault from public.savings_vaults
    where id = p_vault_id and user_id = v_user_id for update;
  if not found then
    raise exception 'Savings vault not found or access denied.' using errcode = '42501';
  end if;

  -- Recheck after the vault row lock so concurrent retries with the same
  -- request id return the committed ledger row instead of creating a duplicate.
  select movement.* into v_existing
    from public.savings_vault_movements movement
    join public.savings_vaults vault on vault.id = movement.vault_id
    where movement.request_id = p_request_id and vault.user_id = v_user_id;
  if found then
    if v_existing.vault_id <> p_vault_id or v_existing.account_id <> p_account_id
       or v_existing.amount <> p_amount or v_existing.direction <> p_direction then
      raise exception 'This request id was already used for a different vault movement.' using errcode = '22023';
    end if;
    return v_existing.transaction_id;
  end if;

  select * into v_account from public.accounts
    where id = p_account_id
      and (
        owner_id = v_user_id
        or secondary_owner_id = v_user_id
        or exists (
          select 1 from public.account_members member
          where member.account_id = accounts.id
            and member.profile_id = v_user_id
            and member.status = 'ACCEPTED'
        )
      )
      and lower(type) in ('bank', 'cash', 'wallet')
    for share;
  if not found then
    raise exception 'Choose one of your bank, cash, or wallet accounts.' using errcode = '42501';
  end if;

  if v_account.opening_date > (statement_timestamp() at time zone 'Asia/Kolkata')::date then
    raise exception 'The selected account has not started yet.' using errcode = '22023';
  end if;

  if p_direction = 'withdrawal' and v_vault.current_balance < p_amount then
    raise exception 'The vault does not have enough balance for this withdrawal.' using errcode = '22023';
  end if;

  v_description := case when p_direction = 'contribution'
    then 'Savings vault contribution · ' || v_vault.name || ' · ' || v_account.name
    else 'Savings vault withdrawal · ' || v_vault.name || ' · ' || v_account.name end;
  v_transaction_id := gen_random_uuid();

  insert into public.savings_vault_movements (
    id, request_id, vault_id, transaction_id, account_id, direction, amount
  ) values (v_movement_id, p_request_id, p_vault_id, v_transaction_id, p_account_id, p_direction, p_amount);

  perform set_config('rr.vault_movement_write', 'on', true);
  insert into public.transactions (
    id, owner_id, initiator_profile_id, from_account_id, to_account_id,
    amount, fee_amount, description, status, savings_vault_movement_id
  ) values (
    v_transaction_id, v_user_id, v_user_id,
    case when v_vault.balance_mode = 'separate' and p_direction = 'contribution' then p_account_id else null end,
    case when v_vault.balance_mode = 'separate' and p_direction = 'withdrawal' then p_account_id else null end,
    p_amount, 0, v_description, 'COMPLETED', v_movement_id
  );

  perform set_config('rr.vault_movement_write', coalesce(v_ledger_guard,'off'), true);
  perform set_config('rr.allow_vault_balance_update', 'on', true);
  update public.savings_vaults
    set current_balance = current_balance + case when p_direction = 'contribution' then p_amount else -p_amount end,
        updated_at = now()
    where id = p_vault_id;
  perform set_config('rr.allow_vault_balance_update', coalesce(v_balance_guard,'off'), true);

  return v_transaction_id;
exception when others then
  perform set_config('rr.vault_movement_write', coalesce(v_ledger_guard,'off'), true);
  perform set_config('rr.allow_vault_balance_update', coalesce(v_balance_guard,'off'), true);
  raise;
end;
$function$
;

CREATE OR REPLACE FUNCTION private.financial_health_excluded_transaction_ids()
 RETURNS TABLE(transaction_id uuid)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private', 'pg_temp'
AS $function$
  SELECT requests.transaction_id
    FROM private.chitti_action_requests AS requests
    JOIN public.transactions AS transactions
      ON transactions.id = requests.transaction_id
     AND transactions.owner_id = auth.uid()
   WHERE requests.owner_id = auth.uid()
  UNION
  SELECT requests.transaction_id
    FROM private.emi_bank_action_requests AS requests
    JOIN public.transactions AS transactions
      ON transactions.id = requests.transaction_id
     AND transactions.owner_id = auth.uid()
   WHERE requests.owner_id = auth.uid()
  UNION
  SELECT payments.transaction_id
    FROM public.obligation_payments AS payments
    JOIN public.obligations AS obligations ON obligations.id = payments.obligation_id
    JOIN public.transactions AS transactions
      ON transactions.id = payments.transaction_id
     AND transactions.owner_id = auth.uid()
   WHERE auth.uid() IN (
     obligations.owner_id,
     obligations.creditor_profile_id,
     obligations.debtor_profile_id
   )
  UNION
  SELECT obligations.related_transaction_id
    FROM public.obligations AS obligations
    JOIN public.transactions AS transactions
      ON transactions.id = obligations.related_transaction_id
     AND transactions.owner_id = auth.uid()
   WHERE obligations.related_transaction_id IS NOT NULL
     AND auth.uid() IN (
       obligations.owner_id,
       obligations.creditor_profile_id,
       obligations.debtor_profile_id
     )
  UNION
  SELECT id FROM public.transactions WHERE owner_id = auth.uid() AND savings_vault_movement_id IS NOT NULL;
$function$
;
