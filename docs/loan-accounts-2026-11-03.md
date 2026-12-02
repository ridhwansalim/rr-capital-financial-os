# Standalone loan accounts — 2026-11-03

Current behavior is documented in `separate-vaults-loan-terms-2026-11-04.md`; the implementation history below predates that update.
The user reported that accounts supported credit cards and Pay Later but not a loan from an independent lender. The user also requested vault starting balances; that remains a separate pending change until they clarify whether those savings are already included in an RR bank/cash balance.

## Implemented

- Add Account → Borrowing → Loan account accepts a lender name, outstanding amount and tracking start date. A loan does not require an existing bank account, approved credit limit or shared credit pool.
- Loans store outstanding as a negative opening balance. The amount field accepts a positive magnitude, consistently with existing credit-card forms.
- Accounts has a separate Loans section and type filter. Loan cards show outstanding without credit availability or utilization.
- Account details offers Record repayment, which opens the existing Transaction modal as a transfer to that loan. Principal repayments reduce debt; loan disbursements are transfers in the reverse direction. Record interest and fees separately.
- Dashboard liability totals include loans; revolving-credit utilization and shared pools continue to include only revolving-credit accounts. Liquid capital allocation excludes loans.
- Calendar personal EMI destinations can include owned loan accounts. The existing payment function records the installment against that balance; it does not calculate amortization or split interest automatically.
- Editing supports loan types and preserves history locks. A loan cannot have a revolving limit or shared credit pool.

## Data and migration

Applied only `20261103120000_standalone_loan_accounts.sql` to linked RR Supabase. It replaces four existing functions without changing their ownership, grants or account access rules. Existing account types retain their prior validation. No financial user rows were changed by the migration.

The rehearsal creates temporary accounts and transfers in a transaction and rolls everything back. It verifies a ₹10,000 loan becomes ₹9,000 after a ₹1,000 repayment and ₹9,500 after a ₹500 disbursement. Positive loan opening balances and revolving limits are rejected. Function-definition checks protect the apply script against overwriting concurrent changes.

## Validation

- `npm test` passed. Updated opening-sign checks and loan principal/fee cash-flow checks passed.
- Application and E2E TypeScript checks passed.
- Nine local browser cases passed: loan creation in desktop/mobile light/dark modes; existing account forms at 1440, 1024, 390 and 320 widths; individual/shared credit writes; prefilled loan repayments at desktop/mobile sizes. The synthetic backend blocks hosted financial requests.
- `npm run lint` completed with existing warnings.
- `npm run build` passed; Vite at localhost:5173 returned HTTP 200.
- Capacitor sync and Android `assembleDebug` passed. All 174 bundled public assets match the synced web files exactly, and the signing certificate matches the existing app. APK: `.qa-checkpoints/RR-Capital-Loan-Accounts-20261103.apk`, web version `2026.11.3182159029`, SHA-256 `74d107645c3843ee1c21db2f5aa3bfcd0e8c1bf498b53a00dd6eaacd1b42f97d`. ADB has no connected device, so it is not installed. Release metadata was restored byte-for-byte; no live website or public APK was published.

## UI review after implementation

Direction: retain the approved compact account modal and universal dropdown. ENERGY 1 / RHYTHM 1 / MOTION 1. The new fields extend the existing form rather than introducing a separate visual treatment.

- R-26 PASS: loan creation has a real insert handler; Record repayment opens the existing transfer form with the loan destination.
- R-27 PASS: existing account loading, empty and error states remain; the Loans section has an empty state.
- R-32 PASS: fields retain native keyboard behavior and accessible labels; Account type now has an explicit accessible name.
- R-33 PASS: changes live in the normal React/SQL sources and compile into the app; no runtime DOM or stylesheet patch is used.
- R-34 PASS: light and dark loan form tests pass; global theme token file hash is unchanged.
- R-35 PASS: production build and nine browser cases pass; phone-sized and desktop screenshots were inspected.
- R-36/R-38 PASS: lender names and amounts in screenshots are isolated synthetic fixtures, not product claims or live entries.
- R-39 PASS: visible labels and disabled states use existing controls; existing reduced-motion-aware selection transitions remain.
- R-40 PASS: no media or third-party rendering scripts added; no unmeasured speed claims.
- Purpose gate PASS: existing brand typography, coral action, modal elevation and liquid selector are retained as explicitly requested. No new visual effects, decorative assets or palette introduced.
- Liveliness PASS: form title and primary action establish focus; full-width lender field avoids an unused half-row; existing brand controls and spacing provide the identity motif.
- Craftsmanship PASS: no empty controls or filler sections; tested mobile bounds and narrow-screen borrowing tab; theme hash `1B73C4B6BD68B80C061197A93711B1B9A5A7AFA7C824A5D68D59A304358576D3`.

## Preservation

Scoped source checkpoint: `design-backups/before_vault_opening_loan_accounts_20261103/`. Some Dashboard checkpoint punctuation contains replacement characters; do not restore that file wholesale. Reverse only the loan classification/label edits if reverting this feature. SQL source definitions captured under `.qa-checkpoints/loan-vault-*.sql` are the pre-change versions; schema rollback must also preserve any later loan data rather than blindly restoring old validation.

The pending vault enhancement has not changed vault balances, creation, reservations or net worth.
