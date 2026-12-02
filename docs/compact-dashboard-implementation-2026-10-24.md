# Approved compact dashboard core — 2026-10-24

User approved the REA core layout. Optional features were excluded.

Implemented dashboard-scoped container queries: wide at 1120px usable width, middle at 720px, single column below. Data uses 6/6 heroes, 7/5 Cash Flow and Accounts, 7/5 Activity and Exposure, then full-width Schedules. Middle retains accessible DOM order and stacks ledger pairs. Schedule previews use two columns only above 816px of schedule content width, preserving all eight entries. Card insets are 16px (heroes 18px), gaps 16px wide/12px narrow. Dashboard title 36px/30px; sticky selector spacing reduced to 12px without changing selector styling or contrast handling.

Visuals preserve all eight charts: Trend 8 / Gauge 4, then Expense / Outflows / Income, then Net / Allocation / Resilience. Chart wrappers 240px for the wide pair and 220px standard; narrow Trend 225px and Gauge 200px. Exact summary currencies wrap, with Net flow full width on phones. Theme tokens, conditional features, calculations, table-only scrolling, privacy, safe areas, count-up boundaries, lazy chart loading and cached contrast remain.

Validation: npm run build; E2E TypeScript; seven existing motion/performance tests; two new layout tests covering 1440, 1024, 768 and 390px in both themes and both scopes; negative crore currency/privacy test. All pass. Performance counters remain zero chart comparisons during summary count-up and ten canvas color reads during scrolling. cap sync and assembleDebug pass.

Responsively desktop inspected with real account data for both Data and Visuals. Mobile DOM verified and automated mobile geometry passed; Responsively mobile screenshot capture fails with UnknownVizError, so a real mobile visual screenshot was not verified. ADB devices returned no phone on two checks; latest APK built but not installed.

Rollback: design-backups/dashboard_before_compact_20261024, all 382 saved files pass SHA256 integrity. Restore source selectively from this snapshot, never reset the dirty worktree or database. Core source files changed: src/screens/Dashboard.tsx, src/index.css, src/components/dashboard/VisualIntelligenceGrid.tsx, src/components/dashboard/visual-intelligence.css. Tests added in e2e/readiness.spec.ts. Build regenerated dist, public/version.json, public/ota/manifest.json, and Android bundled assets/APK. Snapshot untouched.

Awaiting user visual review; this is not final Dashboard QA approval.
