# Additional visual test history

The user approved the first Forma dashboard design and requested more test data for the visuals. Their earlier choice to mix test data into the current account remains in force. A separate `[RR VISUAL 3Y]` dataset was added through the signed-in application's ordinary, owner-checked ledger APIs. Earlier `[RR TEST 3Y]`, `[RR STRESS 3Y]` and other records were preserved.

## Verified additions

- 2,052 completed ledger transactions across 36 months: 1 November 2023 through 24 October 2026.
- 216 income entries, 1,728 expenses and 108 transfers/card repayments. Fees are included where applicable; 1,944 entries are categorized.
- 21 categories: five income categories and sixteen expense categories. Income spans salary, consulting/freelance, dividends/interest and other income.
- 32 labelled test contacts/payees and four dedicated accounts: bank, cash, wallet and credit.
- Activity on 864 distinct dates, with fifteen deficit months in this new dataset. Varying amounts, frequencies and seasonal waves produce both positive and negative periods.

The accounts use explicit synthetic opening balances to support the historical spending. These are opening-balance assets, not extra lump-sum income transactions. Current dashboard balances therefore include additional test capital, while trend charts use the dated ledger activity.

## Integrity and recovery

Read back every page of the added ledger, checked all statuses/IDs against import receipts, and reconciled all four account balances against opening balances plus completed movements and fees. Counts, categories and balances passed; no import errors remain.

Fixed owner/version-scoped request IDs make interrupted ledger posts idempotent. Completion is recorded and the import button is disabled. The browser receipt key is `rr-visual-history-20261024-v1:<owner UUID>`. A local copy containing the new test record identifiers is saved under `.qa-checkpoints/visual-history-receipt-20261024.json`; preserve it for future targeted cleanup. Do not clear previous receipts or run older fixtures.

Preparation files: `.qa-checkpoints/seed-visual-history.ts` and `.html`. This helper never imports automatically; it requires its explicit run action. A completed owner receipt disables execution. No schema, permissions, identities, registered-user approvals, external messages or real-bank operations were changed. No earlier rows were deleted or overwritten.

## Dashboard verification

Refreshed the connected desktop1440 and mobile394 previews and selected This year. Both display eight chart cards, seven expense composition groups (six plus a remainder), six ranked payee groups, four income streams and three capital-allocation segments. The selected year's ten recorded months contain seven negative periods after combining all existing and new data. Both viewports remain within screen width.

This is account-side data, so authenticated web/PWA/Android sessions see it after refreshing; no application-source or APK rebuild was required for this addition. The Redmi remains disconnected, so physical-device display was not verified. The first dashboard design is accepted on web; the synchronized QA checkpoint remains Stage 2 while reviewing the enriched data and pending device installation/inspection.
