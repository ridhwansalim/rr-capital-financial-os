# Vault starting balances — 2026-11-04

Current behavior is documented in `separate-vaults-loan-terms-2026-11-04.md`; the implementation history below predates that update.
The user chose both funding options when creating a vault. The approved account and modal theme remains in use. Standalone loan accounts from the preceding change remain available.

## Behavior and accounting

Create vault now includes Starting balance, Start tracking from, and a universal dropdown:

- **Already in an RR bank/cash account** (`reserved`): the starting amount reserves existing money. It adds no asset and creates no income transaction. Later contributions and withdrawals reserve/release money without changing the selected account's recorded balance.
- **Separate savings not recorded in RR** (`separate`): the starting amount adds a separately held savings asset. It creates no income transaction. Later contributions debit the selected real account; withdrawals credit it. The opposite change in the vault preserves net assets. A vault transfer remains a transfer in Ledger, Reports and dashboard cash flow.

Both modes respect Exclude from spendable liquidity. Account earmarks are capped against account liquidity, with a visible shortfall notice. Separate savings are never used to hide a shortage in account-backed earmarks. Shared `vaultFinancialPosition()` arithmetic drives Dashboard, Accounts, wellness reserves and Android widget totals through the existing insight snapshot.

Example: bank ₹1,000 + separate vault ₹300 = ₹1,300 in assets. With an account-backed reserve of ₹200 and the separate vault excluded from spendable cash, spendable liquidity is ₹800. Separate vault contributions and withdrawals preserve the combined balance. The account allocation chart keeps protected vault values out of its geometry and labels its account-only scope explicitly.

Vault details shows the recorded starting amount and date. The amount uses the existing eye/PIN/biometric privacy gate. Starting balances are not fabricated history movements and are excluded from Added/Released this month. Legacy vaults retain their prior balance, reserved accounting and movement history; their unknown starting dates remain unset.

## Persistence and safeguards

Applied only `20261104010000_vault_opening_balances.sql` to linked RR Supabase. Existing balance amounts were preserved. Added `balance_mode`, `opening_balance` and `opening_date` to savings vaults; existing rows default to reserved, zero recorded opening and no inferred opening date.

`create_savings_vault` derives the owner from the authenticated session. A stable client UUID and transaction lock make retries return the same vault. Names, dates, monetary precision, funding mode and configured icon/color choices are validated. A repeated request with different contents is rejected. Direct balance edits, changes to the opening position or funding mode, and deletion of nonempty vaults are rejected.

Separate movements use one real ledger endpoint plus the existing vault movement marker. A private trigger verifies the ledger amount, owner, endpoint, movement direction and vault basis against the movement row. Vault history cannot be edited or attached to an arbitrary ledger entry. No account permissions were broadened. Reports, budget expense queries, wellness exclusions and dashboard insight queries exclude marked vault transfers from income/expense totals.

The existing direct zero-balance reserved creation path remains compatible with older clients. Separate-asset totals require the updated client; the old installed APK does not gain that calculation until updated.

## Validation

- A transaction under the actual authenticated database role rehearsed both openings, creation retry, no opening income, contribution/withdrawal balances, asset conservation, movement retry, future dates, fractional-paisa rejection, tamper prevention, nonempty deletion, and cross-owner rejection. All fixtures and schema rehearsal changes rolled back.
- Full `npm test` passed, including six vault accounting cases integrated into the normal test command. Application and E2E type checks passed. Lint completed with existing warnings.
- 28 distinct isolated browser cases passed across creation, editing, privacy, transfer retries, offline draft retention, dashboard totals, and light/dark viewport containment. Three creation cases were rerun after removing duplicate vertical spacing. Fixtures use a synthetic backend and block hosted finance requests.
- Production `npm run build`, Capacitor sync and Android `assembleDebug` passed. APK `.qa-checkpoints/RR-Capital-Vaults-And-Loans-20261104.apk` contains both enhancements, web version `2026.11.4002856158`, SHA-256 `83fc91267141b8110df3762ffc03fd9854e650224a50551a5a59d45c76c73f1b`. All 175 bundled public assets match the synced build, and signing certificate SHA-256 is the existing `29861ea2dd5c7cb073339e410d8877af38694c25914d1f1f5163f58ca60c4725`. The phone is disconnected; it has not been installed or physically tested.
- Restored the three release metadata files byte-for-byte after packaging. No live website or public APK was published. Vite at localhost:5173 returned HTTP 200.
- Source checkpoint: `design-backups/before_vault_opening_both_modes_20261104/manifest.json`. Restore only relevant source files; reverting database semantics after separate vaults have been created requires preserving those assets and history.

## UI review after implementation

Direction: extend the approved compact vault editor with its existing typography, coral primary action, field surfaces, universal dropdown and date picker. ENERGY 1 / RHYTHM 1 / MOTION 1. No new decorative assets or global theme tokens.

- R-26 PASS: Create vault calls the real authenticated RPC; both dropdown options have distinct accounting paths; transfer controls use the existing transaction form.
- R-27 PASS: loading, validation and error states remain; creation retries have a stable request ID.
- R-32 PASS: new amount, date and funding controls have accessible names and retain native keyboard behavior; existing modal focus and close handling remains.
- R-33 PASS: the feature is implemented in compiled React/TypeScript and SQL sources; no runtime patch or DOM overlay is used.
- R-34 PASS: creation and existing vault flows passed in light and dark themes; `src/index.css` hash is unchanged.
- R-35 PASS: production build and browser flows passed; desktop, phone-sized and narrow-screen screenshots were inspected.
- R-36/R-38 PASS: screenshot values are explicitly synthetic fixtures; no live data or performance claim is fabricated.
- R-39 PASS: visible field labels, existing focus/disabled states, viewport bounds and privacy checks passed; existing reduced-motion-aware modal controls are preserved.
- R-40 PASS: no media assets, fonts, third-party rendering scripts or unmeasured performance claims added.
- Purpose gate PASS: modal elevation and liquid controls follow the user's approved brand. No additional effect or palette introduced.
- Liveliness PASS: vault name, starting position and funding basis precede optional goal/appearance fields; the primary creation action anchors the form. Duplicate vertical spacing was removed to fit more content.
- Craftsmanship PASS: existing reserved vaults remain compatible, new balances are explained and protected, and required scroll stays inside the viewport without horizontal overflow.

The overall synchronized QA tour remains active. This feature still needs the user's visual approval, and the phone must reconnect for APK installation.
