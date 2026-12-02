# Three-year QA dataset — 2026-10-24

The user explicitly selected their current signed-in account and authorized mixing in test financial data. Imported through the authenticated application client and normal `post_ledger_transaction` / `set_transaction_category` APIs; no administrative credentials or direct ledger writes were used.

Verified import: 612 completed entries over 36 calendar months, 2023-11-01 to 2026-10-24. Includes 108 income, 396 expenses and 108 transfers. The 504 income/expense entries have categories. There are four dedicated test accounts, eleven categories and six contacts. Display names/descriptions begin `[RR TEST 3Y]`. Starting test assets total ₹160,000.

Verified ending balances:

- Everyday Bank: ₹1,544,199.00
- Cash Wallet: ₹146,238.00
- Rewards Card: ₹0.00
- Reserve Bank: ₹465,530.00

The account had 17 owned accounts and 19 transactions before import. Test entries reference only the four newly created accounts; existing financial records were preserved. Category creation uses the existing restricted name/color columns, allowing the backend to derive ownership and IDs. No grants or schema were changed.

The local preparation source is `.qa-checkpoints/seed-three-years.ts` and its temporary HTML runner. It is outside application routes and production assets. Automatic execution was removed after the verified import. Stable owner-derived account/contact/request UUIDs and the normal ledger idempotency API prevent duplicate postings on resume. Category identity is recovered by its unique owner/name. The verified manifest, including actual transaction IDs, is stored in the importing browser under `rr-qa-three-years-20261024-v1:<owner UUID>`. Do not clear it or reseed a different account without an explicit request. Do not run the old historical fixture SQL.

This dataset exercises accounts, income/expense categories, contacts, transfers, cash flow, reports and chart date ranges. It does not create approval requests, obligations, schedules, vault movements or other workflow-specific records.

Separately, the approved Transaction Suggestions APK was installed successfully on the Redmi with `adb install -r` and launched through its pending-transactions deep link. The phone disconnected again later; no rendered-device verification is claimed.
