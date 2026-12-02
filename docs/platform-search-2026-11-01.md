# Whole-platform search - 2026-11-01

Extends the approved Settings keyword work to the whole platform. Public page metadata and everyday aliases live in `src/lib/platformSearch.ts`; LiquidSearch consumes the same Settings control descriptors as SettingsWorkspace. Includes all non-detail destinations and Notifications. Optional modules remain gated. Exact titles rank first; specific Settings controls lead broad page vocabulary matches.

Examples: friends/family -> Contacts; pots/goals -> Savings; due bills -> Calendar; chitty -> Chittis; credit cards -> Accounts; analytics -> Reports; unsent -> Offline queue; parsed suggestions -> Notifications. Supports whitespace/punctuation-normalized multiword matching and single letters. New transaction, Track P2P debt and Split a bill shortcuts open existing forms without posting data. Layout recognizes the existing widgetAction URL convention plus debt.

Authorized record matches learned while searching are kept in a bounded memory-only index (500 rows, 60 seconds per row). They can match another query or a reopened search immediately while the cloud refreshes. The index clears on owner changes/sign-out and acknowledged financial, contact, vault and feature change events. Query caches and pending responses invalidate with it. No persistent financial search index, global profile-directory fetch, financial write, migration or dependency added. Unknown/unloaded records still depend on network latency; do not claim every server record is instant. Existing progressive responses, cancellation, keyboard identity, grouping and profile-synced search history remain.

Ledger coverage now includes joined transaction category names and recent records for recognized income/expense/transfer terms in addition to amounts, descriptions and linked people. Underlying RLS policies continue to scope results.

Rollback: `design-backups/before_platform_search_20261101/manifest.json` preserves the preceding LiquidSearch, Layout, Settings index and tests. New platformSearch.ts is listed here. Restore only scoped changes; the repository contains unrelated work. Theme variables, approved top cap and dedicated Settings search were retained.

Local preview only. Production installer/API release assets are not staged or published. Redmi installation requires a connected authorized device.

Validation: full npm test, app/E2E type checks, lint (existing warnings), build, Capacitor sync and Gradle passed. Eleven browser regressions passed at desktop/mobile widths, including delayed cloud, keyboard order, owner-specific history, cache invalidation and category/type queries. APK 170 embedded files match synced sources. Local preview SHA256 b284136c163315b5b5b0beb219c4af4f52975e514a18aa05aa4e036f431cca4c. Artifact: .qa-checkpoints/RR-Capital-Platform-Search-Preview-20261101.apk.
