create table if not exists public.savings_vaults (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 80),
  target_amount numeric(14, 2) not null default 0 check (target_amount >= 0),
  current_balance numeric(14, 2) not null default 0 check (current_balance >= 0),
  color text not null default 'emerald',
  icon text not null default 'vault',
  exclude_from_liquidity boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists savings_vaults_owner_created_idx
  on public.savings_vaults(user_id, created_at desc);

alter table public.savings_vaults enable row level security;
drop policy if exists "Owners manage their savings vaults" on public.savings_vaults;
create policy "Owners manage their savings vaults"
  on public.savings_vaults for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

revoke all on public.savings_vaults from public, anon, authenticated;
grant select, insert, update, delete on public.savings_vaults to authenticated;

create table if not exists public.savings_vault_movements (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique,
  vault_id uuid not null references public.savings_vaults(id) on delete restrict,
  transaction_id uuid not null unique references public.transactions(id) on delete restrict deferrable initially deferred,
  account_id uuid not null references public.accounts(id) on delete restrict,
  direction text not null check (direction in ('contribution', 'withdrawal')),
  amount numeric(14, 2) not null check (amount > 0),
  created_at timestamptz not null default now()
);

alter table public.transactions
  add column if not exists savings_vault_movement_id uuid unique
    references public.savings_vault_movements(id) on delete restrict deferrable initially deferred;

alter table public.transactions drop constraint if exists transactions_accounts_valid;
alter table public.transactions add constraint transactions_accounts_valid
  check (
    (savings_vault_movement_id is null and (from_account_id is not null or to_account_id is not null)
      or savings_vault_movement_id is not null and from_account_id is null and to_account_id is null)
    and (from_account_id is null or to_account_id is null or from_account_id <> to_account_id)
  );

create index if not exists savings_vault_movements_vault_created_idx
  on public.savings_vault_movements(vault_id, created_at desc);

alter table public.savings_vault_movements enable row level security;
drop policy if exists "Owners read their vault movements" on public.savings_vault_movements;
create policy "Owners read their vault movements"
  on public.savings_vault_movements for select to authenticated
  using (exists (
    select 1 from public.savings_vaults vault
    where vault.id = vault_id and vault.user_id = auth.uid()
  ));
revoke all on public.savings_vault_movements from public, anon, authenticated;
grant select on public.savings_vault_movements to authenticated;

create or replace function public.guard_savings_vault_balance()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if new.current_balance <> 0 and current_setting('rr.allow_vault_balance_update', true) is distinct from 'on' then
      raise exception 'Vault balances must be changed through a linked contribution or withdrawal.' using errcode = '42501';
    end if;
    return new;
  end if;

  if new.current_balance is distinct from old.current_balance
     and current_setting('rr.allow_vault_balance_update', true) is distinct from 'on' then
    raise exception 'Vault balances must be changed through a linked contribution or withdrawal.' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.guard_savings_vault_balance() from public, anon, authenticated;

drop trigger if exists savings_vault_balance_guard on public.savings_vaults;
create trigger savings_vault_balance_guard
  before insert or update on public.savings_vaults
  for each row execute function public.guard_savings_vault_balance();

create or replace function public.adjust_savings_vault_balance(
  p_vault_id uuid,
  p_account_id uuid,
  p_amount numeric,
  p_direction text,
  p_request_id uuid
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_vault public.savings_vaults%rowtype;
  v_account public.accounts%rowtype;
  v_transaction_id uuid;
  v_movement_id uuid := gen_random_uuid();
  v_existing public.savings_vault_movements%rowtype;
  v_description text;
begin
  if v_user_id is null then
    raise exception 'Sign in to update a savings vault.' using errcode = '42501';
  end if;
  if p_request_id is null or p_amount is null or p_amount <= 0 or p_amount > 999999999999.99 then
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

  insert into public.transactions (
    id, owner_id, initiator_profile_id, from_account_id, to_account_id,
    amount, fee_amount, description, status, savings_vault_movement_id
  ) values (
    v_transaction_id, v_user_id, v_user_id, null, null,
    p_amount, 0, v_description, 'COMPLETED', v_movement_id
  );

  perform set_config('rr.allow_vault_balance_update', 'on', true);
  update public.savings_vaults
    set current_balance = current_balance + case when p_direction = 'contribution' then p_amount else -p_amount end,
        updated_at = now()
    where id = p_vault_id;
  perform set_config('rr.allow_vault_balance_update', 'off', true);

  return v_transaction_id;
exception when others then
  perform set_config('rr.allow_vault_balance_update', 'off', true);
  raise;
end;
$$;

revoke all on function public.adjust_savings_vault_balance(uuid, uuid, numeric, text, uuid) from public, anon;
grant execute on function public.adjust_savings_vault_balance(uuid, uuid, numeric, text, uuid) to authenticated;
