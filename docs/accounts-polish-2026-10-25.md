# Accounts page polish — 2026-10-25

User approved all five proposed changes: compact aligned cards, clearer persistent actions, phone-friendly section totals, one search/filter row, and one summary per shared credit pool. This implementation is awaiting visual approval in QA Stage 5.

## Changes

- Scoped Accounts styling in `src/styles/accounts.css`. Existing RR Capital theme variables drive surfaces, borders, semantic colors, and a readable clay accent variant. No global theme tokens changed.
- Responsive account grids follow the available content width: one column below 620px, two from 620px, and three liquid-account columns from 880px. Credit and linked-card grids use up to two columns. CSS subgrid aligns identity, balance, and action rows without a fixed card height; the fallback remains a flowing card layout.
- Edit icons remain visible at all sizes; mobile targets are at least 44px. Account-health controls now say `Account settings`, alongside the existing account-specific deduction/fee action. All minimum-balance, billing-date, warning, save/cancel/clear, owner restrictions, modal, and adjustment behavior remains available.
- Section totals move below their headings on phones. Large INR values use tabular numerals; narrow standalone-credit cards stack amounts when necessary.
- One immediate local search and native account-type selector. Search covers account name, institution, network, last four digits, co-owner label, and pool name. It makes no new backend account requests. Clear filters restores the full view, including masked vault cards. No-match states are explicit. Section totals continue to describe all accounts and are labelled accordingly when filters are active.
- Each shared pool has one combined limit, outstanding, available credit, utilization bar, and over-limit cue. Its linked cards show individual outstanding balances and retain edit, fee, and health actions. Pool totals are computed from all accessible linked accounts before filtering, and a partial-match caption explains when only some cards are shown. Independent cards retain their individual available credit and utilization.
- Spotlight/account-focus navigation clears display filters, including repeated navigation to the same account, then focuses the requested card. Data refreshes do not repeatedly steal focus.
- Existing liquidity/debt calculations, balance loading/cache, account writes, vault masking, Add/Edit forms, and unrelated dashboard/navigation components are unchanged by this task.

## Preservation

`design-backups/accounts_before_polish_20261025/manifest.json` preserves the original Accounts screen, AccountHealthControls, readiness tests, and QA checklist, with SHA-256 hashes. To revert only this polish, restore the two application files and remove the new `src/styles/accounts.css` import/file. Restore test/checklist hunks selectively if later work has been added. Never broadly restore the dirty repository. This checkpoint is newer than the page-loading checkpoint and preserves the approved loading improvement.

## Validation

Targeted browser checks cover both themes, 1440/1024/390/320px viewports, aligned balances/footer actions, visible edit controls, large negative INR amounts, pool summary uniqueness, local search/type filters, unchanged full-pool totals under partial matches, no-match recovery, account-focus integration, health-form access, ownership restrictions, existing edit forms, fee targeting, and repeat-navigation caching. Browser tests use an isolated synthetic backend; live previews were inspected read-only.

Final immutable production-preview run: 9/9 passed. App and E2E TypeScript checks, account-relationship unit checks, `npm run build`, and `npx cap sync android` passed. The final account-focus check includes returning to the same focused account after hiding it with filters. Native packaging results are recorded in the project memory log. Physical Redmi installation/review remains pending when ADB has no connected device. The overall QA journey remains incomplete until the user approves each remaining stage and required native checks.

Final Android packaging: Gradle `assembleDebug` passed; APK is 15,377,011 bytes and embedded Accounts JS/CSS byte-match the current dist. ADB has no attached device, so APK installation and on-device approval remain pending.
