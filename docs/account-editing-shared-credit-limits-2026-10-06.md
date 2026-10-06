# Account Editing, Negative Balances, and Shared Credit Limits

## Status

Implemented and verified locally on 2026-10-06. This is a local build and APK update; no production web deployment was performed.

## Implementation

- Added account `last_four` and owner-scoped `update_account_profile_and_adjustment` RPC in migration `20261006140000_account_last_four_and_credit_pool_editor.sql`.
- Expanded Add/Edit Account UI with account type, institution, last four digits, credit terms, notes, balance correction, and shared credit-limit selection.
- Balance corrections are recorded as completed account-to-account adjustment transactions; the historical opening balance is not rewritten.
- Added account-level “Record deduction / fee” actions using the expense transaction flow. Negative liquid balances are permitted and shown in rose.
- Added shared credit pool totals, combined utilization/available credit, and per-card outstanding displays in Accounts and Account Detail.
- Added account editor/deduction UI E2E coverage.

## Verification

- TypeScript/build, unit tests, lint, E2E typecheck, and full Playwright suite passed. Full E2E: 27 passed.
- Vite production build passed; only existing large-chunk/PWA deprecation warnings remain.
- Capacitor sync and Gradle debug APK build passed.
- APK copies: `RR-Capital.apk`, `public/android/RR-Capital.apk`, and `dist/android/RR-Capital.apk`.
- APK SHA-256: `88b595011438108df1a1ae0fa379f81b359d582ee933c4749838f25ead1aeefd`.
- APK is debug-signed; use a compatible debug build for sideload testing.
- Local Vite server: `http://localhost:5174/` (HTTP 200).

## Notes

- Existing ledger history locks account type and tracking start date to protect historical integrity.
- The local UI points to the configured Supabase backend, so interactive manual testing writes to that account data. Use a designated test account.
- Supabase advisor output still reports broader existing policy/index findings; no build blocker was found.
