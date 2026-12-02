# Page loading and repeat navigation — 2026-10-25

The user approved the compact Edit Account modal, then reported seconds of data loading across most pages, including returning to recently visited pages. The QA tour remains paused at that performance issue; Accounts List is the next unreviewed stage.

## Result

- Added an authenticated-workspace, memory-only snapshot cache: eight completed datasets, five-minute expiry, least-recently-used eviction, in-flight read deduplication, and generation guards against superseded responses. No auth tokens, PINs, or biometric verification state are cached here.
- Repeat visits render a completed snapshot immediately and refresh in the background. A small Updating status and an error/Retry status explain refresh state. Failed refreshes retain the last good snapshot.
- ProtectedRoute keys the provider to the authenticated owner. Actual identity changes and sign-out clear workspace snapshots; repeated same-owner SIGNED_IN events no longer blank optional feature flags.
- Acknowledged financial writes invalidate snapshots across pages. The Supabase fetch observer recognizes an explicit set of financial tables/RPCs; read RPCs, auth, and automatic profile preference writes do not cause refresh loops. Existing financial-change events remain supported.
- Focus and reconnect revalidate data without clearing the currently displayed snapshot. Optional-feature refresh failure retains that owner's loaded navigation.
- Main pages use atomic datasets rather than committing each intermediate query separately. Independent reads and label enrichment run together; redundant identity reads were removed where the authenticated owner is already available.
- The dashboard retains its preset cache and approved transitions. Returning to it can restore its completed summary, recent activity, and range datasets. Date-range request cancellation/latest-range behavior remains intact.
- Background installment-occurrence queries use a bounded worker queue rather than starting every schedule RPC at once. Settings profile loading no longer waits for Telegram delivery status.

Covered datasets: Accounts, Account Detail (keyed by account ID), Ledger, Chittis, Debts, Calendar, Contacts, Customer 360 (keyed by kind and ID), Budgets, Savings Goals, Shopping Lists, Financial Health, Reports (keyed by date range), notification History, dashboard summaries/recent activity/ranges, and vault metadata. Approvals and security/profile settings continue to load fresh. The approved form layouts, financial formulas, dashboard geometry, theme tokens, and count-up/chart animations were preserved.

## Validation

- Eight cache/concurrency/invalidation unit tests passed, including owner isolation, TTL/eviction, rejected refreshes, superseded reads, StrictMode replay, and bounded parallel work.
- Feature flag, dashboard insight date math, report navigation, account relationships, and budget math regressions passed.
- App and E2E TypeScript checks passed.
- Final production-preview suite: 10/10 passed. It deliberately holds backend responses while revisiting Accounts on desktop and mobile, tests Retry after failure, invalidation after an acknowledged edit, parameterized Account Detail isolation, twelve financial routes within one workspace, Settings delivery independence, latest-range wins, range error recovery, cached presets, and credit-pool edit semantics.
- Earlier approved Add/Edit responsive checks also passed in both themes.
- `npm run build`, `npx cap sync android`, and Gradle `assembleDebug` passed. The debug APK is 15,373,249 bytes; its embedded entry/account/dashboard/detail assets match the latest dist files. ADB showed no device, so installation and on-device inspection remain pending.
- Live Responsively requests were read-only for financial records. Existing automatic profile/navbar persistence remains active; no test financial records were created or edited.

The saved development profiles are `.qa-checkpoints/page-loading-baseline.json` and `page-loading-after.json`. Repeat Accounts/Ledger visits rendered without waiting for completed page requests, but cold loads varied materially under concurrent build/browser/network work. These samples do not establish a universal first-load speed improvement. Initial visits and expired/evicted datasets still require the server; snapshots do not persist across full reloads or app restarts.

An additional broad historical readiness check flagged mobile Reports document overflow (592px at a 390px viewport). The same check also has unrelated realtime-console assumptions. Reports layout was not redesigned during this loading fix; its overflow remains a QA follow-up. Final targeted coverage explicitly checks functional loading and JavaScript errors, and does not claim the broad historical suite passes.

## Restore checkpoint

`design-backups/page_loading_before_snapshots_20261025/manifest.json` lists 26 original files with verified SHA-256 hashes. Restore only these explicit files if reverting the loading work. Remove the new files `src/lib/pageData.tsx`, `pageDataCache.ts`, `pageDataMutation.ts`, `page-data.css`, `concurrentReads.ts`, and `supabase/tests/page_data_cache.test.mjs` when restoring their consumers. The checkpoint includes the approved Add/Edit UI state through its consumers; do not use a broad Git restore in this dirty workspace. Preserve subsequent unrelated edits when restoring tests or documentation.
