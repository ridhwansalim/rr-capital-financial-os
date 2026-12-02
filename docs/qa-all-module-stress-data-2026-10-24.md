# All-module financial stress dataset — 2026-10-24

User explicitly requested large, fluctuating data across all possible financial entry types over the last three years. Their previous instruction to use the current account remains in force. Added a second, separate dataset with the `[RR STRESS 3Y]` prefix; preserved the previous `[RR TEST 3Y]` dataset and existing records. All financial writes used the signed-in application's normal ledger/workflow APIs. No administrative SQL, schema changes, disabled protections, external messages or requests to real users were used.

## Verified additions

- 2,175 completed ledger rows over 36 calendar months, November 2023–October 2026; 983 categorized. Includes 1,241 ordinary varied transactions, two visibly labelled test capital funding entries, 365 installment payments, six Chitti claims, 156 vault movement ledger rows, 72 P2P transactions, 36 split bills, nine peer EMI processing fees, and 288 shared-pool card purchases/repayments.
- 12 new accounts, including two shared credit pools with four linked cards; 18 categories; 24 test contacts; eight account health configurations.
- 18 Chittis, including actual installments and six claims. Occurrences: 178 paid, 34 missed, 22 unconfirmed, 282 scheduled.
- 18 personal bank/credit EMI schedules and 12 peer EMI schedules. Personal occurrences: 187 paid, 23 missed, 20 unconfirmed, 286 scheduled. Two personal EMI schedules were cancelled through the supported RPC.
- 12 savings vaults with 156 linked movements. Progress spans 0%, 2.5%, 4%, 12%, 18%, 31%, 55%, 67%, 82%, 99%, 115% and 150%; included/excluded liquidity settings and all six supported colors/icons are represented.
- 18 savings goals with 648 dated planning contributions. These planning records do not post ledger transactions.
- 13 budget envelopes with different limits and rollover choices; 24 income/expense/transfer templates.
- 36 monthly shopping lists and 288 items with mixed purchase states; 15 archived lists.
- 156 obligations across 72 ordinary lent/borrowed debts, 72 split shares and 12 peer EMI obligations; six saved split groups.
- 36 synthetic parsed suggestions represented by 48 source records, including 12 SMS/notification pairs. Three canonical suggestions were dismissed, leaving 33 pending test suggestions. Existing device-parsed suggestions were preserved.

## Verification and variation

Read all owner ledger pages rather than relying on the default 1,000-row limit. Reconciled all 12 added account balances to opening balances plus completed ledger movements; reconciled all 12 vault balances to their movement histories; checked schedule paid counters against occurrence states. All expected collection counts passed with no phase or reconciliation errors. Exact audit summary: `qa-all-module-stress-data-2026-10-24.json`.

There are 24 loss-making months. The lowest test monthly net is -₹5,257,080.35 (June 2026). November 2023 includes explicitly labelled artificial starting capital and has net ₹27,474,226.40. These are synthetic stress amounts, not real financial results. Card histories include high utilization and over-limit examples, following the app's existing soft-limit behavior.

## Date and workflow limits

- Historical ledger transactions, goal contributions and installment payments use supported occurrence dates. Calendar schedules also include future installments so due/forecast controls can be tested.
- Vault movement and Chitti claim APIs stamp the current time; their timestamps were kept truthful. Vault creation dates and schedule start dates span the testing window. Optional planning objects whose creation timestamps are server-managed were created now and carry month-labelled names or dated contributions where supported.
- Chitti cancellation is blocked by the existing progress guard and has no supported client cancellation action. The attempted change was rejected atomically; the Chittis were left intact. No protection was bypassed to invent cancelled states.
- Registered-user approvals, joint invites and settlement approvals require a second consenting test participant. No requests were sent to real users and no identities or approval states were fabricated. Calculators derive results from inputs; they have no persistent entry collection to seed. Existing profile identity and security settings were preserved.

## Audit and retry handling

Local preparation sources: `.qa-checkpoints/seed-all-modules.ts`, `seed-stress-extra.ts`; read-only check: `verify-stress-data.ts`. Source syntax checks passed. Automatic execution was removed after completion. No production app bundle or APK change was needed for account-side data.

Owner-specific receipts are stored in the importing Responsively browser under `rr-all-module-stress-20261024-v1:<owner UUID>`, `rr-all-module-stress-extra-20261024-v1:<owner UUID>`, and `rr-stress-verification:<owner UUID>`. Preserve them. Workflow and ledger requests use stable IDs; restricted metadata tables use their existing permitted name/field grants. Do not replay old historical SQL fixtures, clear receipts, reseed other accounts, or remove these records without a new user instruction. Do not rerun the main installment phase after the supplemental cancellation phase without reviewing cancelled schedule handling.
