# Multiple transaction reference tags - 2026-10-30

The user chose **Multiple reference tags - link people without creating debts**. The previous Transaction form supported a single registered profile or shadow contact. The new People picker selects up to 20 registered people, existing owned contacts or new contact names, with removable chips and duplicate prevention. It remains in Advanced options. A plain transaction still posts through its existing API; tagged entries use the new atomic reference API. Tags never split the amount, create a debt/share/approval or grant another person access to the entry.

The credit-limit explanation is now optional expandable help and only appears when the selected account is Credit or Pay Later. It no longer occupies space on ordinary bank/cash transactions.

## Storage and integrity

Migration `20261026070000_transaction_reference_tags.sql` adds an owner-scoped reference table, private immutable request metadata, an atomic authenticated posting function and an owner-scoped name/list function. It was applied to the linked RR Capital project on 2026-10-30 after isolated SQL validation. The old ledger posting signature and existing single-person records remain compatible. New reference-tagged entries leave legacy counterparty fields empty so references do not change financial semantics.

The atomic function validates every person/contact, creates one ledger transaction and all links in one database transaction, and uses the existing parsed-suggestion request mapping and ledger checks. Identical offline retries, including reordered tags, reuse the transaction and do not duplicate contacts. A changed tag payload or financial payload under the same request is rejected. Direct client tag inserts and anonymous posting are forbidden. A tagged profile does not gain access. Owner contact merges preserve links without duplicate profile references; audit-safe transaction replacements copy their reference links.

Local outbox drafts retain the complete selected tags and their owner/request ID. Failed requests are not retried through an API that would discard tags. Acknowledged reference writes invalidate the existing page snapshots. Read RPCs do not invalidate them. Reference loading paginates past PostgREST's response cap.

Ledger displays individual linked person badges, includes reference names in search, and matches all referenced people in contact/profile filters. Customer 360 includes referenced transactions without duplicate rows, with the reference name as a fallback when there is no older financial relationship. Header search and keyboard Spotlight include referenced people and matching entries. Existing account/dashboard amounts and debt calculations were not changed.

## Validation

- The migration and reference-tag SQL tests passed against an isolated restore of the current linked schema. Fixtures were rolled back and the scratch database removed. Tests cover atomicity, unchanged debts/settlements, private owner access, no tag-granted transaction access, repeat/reordered retry, rejected changed payloads and foreign contacts, contact merge and corrected-entry retention. The historical ledger idempotency suite also passed with current-schema fixture setup.
- The full clean core replay was attempted but failed before this migration at the historical `20261006120000_joint_accounts_shared_credit_and_account_profiles.sql`, which drops an already absent policy. No historical migrations were edited. Current-schema isolated validation was used; no clean full-replay success is claimed.
- 13 selected browser checks passed: six compact-entry light/dark/layout checks; desktop/mobile multi-person persistence and linked views; offline replay; current search/history regressions; and transaction occurrence-date rejection and payload preservation. Test fixtures use an intercepted synthetic backend. No live financial transaction was submitted during UI verification.
- App and E2E TypeScript checks, eight page-cache tests and seven offline ownership tests passed. Web build and Capacitor Android sync passed. Native packaging results follow below.
- Linked read-only verification confirmed the migration is recorded, RLS is enabled, authenticated direct inserts and anonymous posting are denied, and the new reference table contained zero rows immediately after migration.

## Preservation and review

`design-backups/transaction_before_multiple_references_20261026/manifest.json` preserves 12 original files with verified SHA-256 hashes, including the compact modal suite and mutation classifier. UI/source restoration must be selective; do not reset this dirty workspace. The additive database schema and any future saved tags should be retained when reverting a visual change rather than dropping data.

Both Responsively previews are positioned on New Transaction with Advanced options open and People visible, zero selected tags, no horizontal overflow and no financial draft submitted. The QA journey has not advanced or approved any component on the user's behalf. Native installation/review requires a connected phone.

Android `assembleDebug` passed. Current APK: 15,383,417 bytes, SHA-256 `b5db621e00639f21c2104a761c28eb90a769e84eaf65a9dd6e7e9cd21277b7c9`. All 94 embedded assets/index/service-worker files byte-match current dist. ADB lists no phone, so installation and actual on-device review are pending.

User review: People reference tagging approved on web on 2026-10-30 (user: good). Native review remains pending connection. Tour returns to remaining Savings Vaults controls.
