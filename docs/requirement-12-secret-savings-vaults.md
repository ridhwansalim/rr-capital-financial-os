# Requirement 12: Secret Savings Pots & Vaults

Status: implemented locally; awaiting Supabase migration application and PWA/Android verification.

## Data model

Create an owner-private `savings_vaults` table:

```sql
create table public.savings_vaults (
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

alter table public.savings_vaults enable row level security;
create policy "Owners manage their savings vaults"
  on public.savings_vaults for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
```

Vault balance changes are recorded in `savings_vault_movements` and linked to ordinary `transactions` rows through `savings_vault_movement_id`. These rows have no bank-account debit/credit endpoint, so account balances and net worth remain unchanged. A vault is an earmark, not a new bank account: avoid double-counting it as a real asset. For `exclude_from_liquidity = true`, subtract the vault's earmarked balance from spendable liquidity once. Never let a vault make spendable liquidity negative solely from exclusion; expose the shortfall separately if earmarks exceed cash.

## Secret display and authentication

- Mask vault balances by default in Dashboard, Accounts, and vault views.
- Provide an eye control. Reveal only after successful verification when the user has enabled App PIN or biometrics; otherwise reveal immediately.
- On Android, use the existing native BiometricPrompt path. On PWA, invoke `verifyAppPin` through a dedicated PIN prompt when a PIN is configured. A cancelled or failed challenge leaves the balance masked.
- Remask on route change, app background/lock, sign-out, and after 30 seconds without user interaction.
- Keep reveal state in component memory only; never persist the unmasked flag or balance in local storage, URLs, logs, push notifications, or home-screen widgets.
- Respect reduced-motion preferences for reveal transitions and label the eye button accessibly.

The current implementation includes the owner-private vault list/create/edit flow, target/color/icon selection, ledger-linked contribution/withdrawal RPC, and masked balances on Accounts, Dashboard, and the Vaults screen. Android build 2026.10.27 / 20261039 is staged locally after the Supabase migration is added. The hosted database migration still needs application before cloud vault operations can succeed.

## Verification scope for implementation

Test RLS isolation, defaults, invalid amounts, contributions/withdrawals and ledger linkage, liquidity exclusion on/off, joint-account interactions, PIN and biometric success/cancel/failure, 30-second timeout, navigation/background remasking, sign-out, and widget privacy. Validate on PWA and an Android device before marking the requirement complete.
