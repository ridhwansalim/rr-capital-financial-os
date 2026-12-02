# Separate vaults and loan terms — 2026-11-04

This supersedes the two-choice vault model and the earlier basic loan-entry guidance. The user requested vault balances that are separate from bank balances, correct loan-entry fields, and a detailed usage example.

## Implemented

- Removed the vault funding-basis selector. Every new vault uses separate-asset accounting. Its opening balance adds a savings asset without an income entry. Contributions debit the selected real account and increase the vault; withdrawals do the reverse. Bank/cash/wallet section totals on Accounts exclude vaults. Dashboard net worth includes both once. The existing spendable-liquidity exclusion toggle remains.
- Inventory found no live vaults or loan accounts before migration. No recorded balances required conversion. The schema rejects account-backed vault creation and guards against silently converting existing account-backed records if any appeared concurrently.
- Loan entry now distinguishes the original amount borrowed from current outstanding principal. Outstanding must be entered explicitly when switching to Loan account. Original amount, lender, tracking date and optional loan terms are available from Accounts and inline transaction account creation.
- Optional terms: actual loan start/maturity dates, total tenure in months, total monthly EMI, monthly due day, optional statement day, annual interest rate and flat/reducing/unspecified interest method. Account details displays these terms. Loan metadata edits use one atomic RPC with the existing account ownership and history checks.
- Reference terms do not create a Calendar schedule, generate bills, charge interest or estimate amortization automatically. Calendar remains the explicit repayment-schedule setup. This avoids inventing lender dates or interest amounts.
- A Calendar loan installment now requires an explicit interest/fee amount, including zero when none applies. The configured EMI is the total paid; the remainder reduces principal. The payment and installment progress update atomically and retries preserve the original split. Interest-only installments leave principal unchanged. Old loan-payment calls without a split are rejected, while existing non-loan EMI calls remain supported.
- Manual/ad-hoc loan repayments expose Principal paid and additional Interest and fees together. One ledger entry debits the source by their total, reduces loan principal only by the principal portion and includes charges in expenses. Ledger shows nonzero interest/fees alongside the transfer. Use Calendar for a scheduled EMI so that installment is also marked paid; do not record the same payment twice.
- Inline account creation preserves whether the user was adding the source or destination account, and avoids INSERT RETURNING ownership-policy visibility issues. Going Back preserves existing transfer endpoints.

## User example

An existing loan originally borrowed ₹1,00,000 and has ₹80,000 principal left. The paying bank has ₹25,000.

1. Accounts → Add Account → Credit line → Loan account. Enter original amount ₹1,00,000, outstanding ₹80,000 and the date that outstanding applies. Add the lender. Enter known terms from the lender; leave unknown reference details blank.
2. Creating this existing loan leaves the bank balance unchanged. Past payments are already reflected in the ₹80,000 opening position.
3. Calendar → Add Recurring → Personal EMI. Enter total EMI ₹5,000, the paying bank, the first payment date to track and final scheduled payment date. Under Advanced credit balance tracking, link the loan account. The schedule does not itself post a payment.
4. On payment, use Pay Bank and enter ₹1,000 in Interest and fees included in this EMI, based on the lender's actual breakdown. RR calculates ₹4,000 principal. Bank becomes ₹20,000, outstanding becomes ₹76,000, expenses include ₹1,000 and the installment is marked paid.
5. The original amount remains ₹1,00,000 as a reference. It does not decrease with payments. Entering an annual rate does not cause RR to guess the monthly interest split.

For a new, unrecorded disbursement, open the loan with zero outstanding and record the loan-to-bank transfer when the funds arrive. Do not record the same borrowing as both an opening debt and another disbursement.

Vault example: bank ₹50,000 and a separate vault opening ₹10,000 means ₹60,000 total assets. Moving ₹5,000 from bank to vault leaves bank ₹45,000 and vault ₹15,000; combined assets stay ₹60,000.

## Validation and rollout

- Applied only migrations `20261104020000_loan_reference_terms.sql` and `20261104021000_separate_vaults_loan_payments.sql`, with captured-function concurrency checks. No user financial data was deleted or seeded.
- Authenticated-role SQL rehearsal and post-apply validation passed: loan terms and atomic edit rollback, principal/charge balances, interest-only payments, idempotent retries, changed-split rejection, cross-owner rejection, separate vault transfers and old-mode rejection. All fixture writes rolled back. The old loan payment route is also verified to reject an unspecified split.
- Full npm unit suite and application/E2E type checks passed. Lint completed with warnings. Browser checks covered 32 distinct cases across desktop/mobile, light/dark, narrow layouts, vaults, loan creation/editing, manual/scheduled payments and inline target creation. A dynamic amount-label issue was fixed before the affected tests passed on rerun.
- Production build, Capacitor sync and Android assembleDebug passed. APK `.qa-checkpoints/RR-Capital-Separate-Vaults-Loan-Terms-20261104.apk`; web version `2026.11.4013141406`; SHA-256 `d1b25b164a06f1c691e75f61799f39461a3aa08c18fdcfa509b72f3eb472f0b5`. All 175 bundled public assets match the synced build, and the existing signing certificate was verified.
- Redmi is disconnected, so the APK has not been installed or physically tested. Release metadata was restored byte-for-byte; no public website/APK release was published. Localhost returned HTTP 200.
- Scoped checkpoint: `design-backups/before_separate_vaults_loan_terms_20261104/`. Database rollback must preserve any real records added after this change; do not drop financial columns or change vault semantics blindly.

## After-implementation UI review

Direction: keep the approved compact account/transaction modal, universal dropdowns/date picker, liquid selectors and existing theme. ENERGY 1 / RHYTHM 1 / MOTION 1. No new visual assets or theme tokens.

- R-26 PASS: account fields persist; loan term edits and scheduled payments have real owner-checked RPCs; inline creation returns to the selected endpoint.
- R-27 PASS: existing loading/error states remain; outstanding requires explicit entry and scheduled interest/fees requires an explicit value, including zero.
- R-32 PASS: dynamic monetary fields now have explicit accessible names; new loan fields retain labels and existing keyboard controls.
- R-33 PASS: compiled React/TypeScript and SQL implement the feature; no runtime DOM patch.
- R-34 PASS: loan terms and installment split passed in light/dark at 1440, 390 and 320 widths; global theme hash remains `1B73C4B6BD68B80C061197A93711B1B9A5A7AFA7C824A5D68D59A304358576D3`.
- R-35 PASS: production/APK builds and browser click-throughs passed. Physical-device review remains explicitly pending.
- R-36/R-38 PASS: example and screenshot amounts are labeled synthetic; no claims of automatic interest calculation, bill generation or unmeasured performance.
- R-39 PASS: focus/disabled/label patterns and reduced-motion controls are preserved; payment account icon overlap was removed.
- R-40 PASS: no new fonts, media, third-party rendering scripts or dependencies.
- Purpose gate PASS: inherited modal elevation, coral action and liquid selection follow the existing approved brand.
- Liveliness PASS: original amount and outstanding form the core; optional terms stay in a disclosure; primary actions remain viewport-contained.
- Craftsmanship PASS: explicit principal/charge semantics, no duplicate bank/vault assets, atomic financial writes and narrow-screen bounds are verified.

The synchronized QA goal remains active, awaiting user review of the changed screens and a connected phone for installation.

## Public release — 2026-11-04

The user authorized immediate deployment after asking whether loan entry duplicates Calendar setup. Accounts records the debt once. Calendar is a separate, optional schedule, not another borrowing entry. Loan reference terms currently do not auto-create that schedule. For scheduled installments, record the payment once through Calendar; do not repeat it manually in Transactions.

- Production is READY: `dpl_2YBpz7seT8wySo9wZ47ft9h3CPHC`, https://financial-os-orcin-ten.vercel.app. Immutable deployment: https://financial-optcaxzyh-ridhwansalims-projects.vercel.app.
- Published web/OTA version `2026.11.4013141406`, native build `20261101`. APK download: https://financial-os-orcin-ten.vercel.app/android/RR-Capital.apk.
- Downloaded production APK is 15,807,479 bytes; SHA-256 equals the tested artifact: `d1b25b164a06f1c691e75f61799f39461a3aa08c18fdcfa509b72f3eb472f0b5`.
- Public web, static/API native manifests and OTA manifest agree. Downloaded OTA archive checksum verified: `5c659f652a12a53e9dc956b333dd606b467a10a2673221f4983d82737ad4abe2`. Production Supabase origin verified; isolated test backend absent.
- Live public sign-in passed at 1440 and 390 widths: HTTP 200, zero horizontal overflow, no page errors or write requests. Authenticated feature checks remain the earlier isolated browser/SQL checks, not live financial writes.
- Frozen source capsule `.qa-checkpoints/loan-vault-release-source-20261104/`; source manifest includes shared AI modules. The first cloud build failed because these shared modules were omitted; the corrected capsule passed forced TypeScript validation and the cloud production build. The failed deployment never replaced production.
- Previous production deployment retained for web rollback: https://financial-v8xbsgwcm-ridhwansalims-projects.vercel.app. An older frontend is not a database rollback and may lack the new loan/vault semantics.
- Receipt: `.qa-checkpoints/loan-vault-live-receipt-20261104.json`. No financial data reset, migration reapply, or new financial fixtures during deployment.
- Redmi remains disconnected. APK published, not installed or physically tested on the phone. The full QA goal remains active.
