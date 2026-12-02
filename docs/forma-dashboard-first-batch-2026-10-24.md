# Forma dashboard first batch — ready for visual review

The user approved compact charts by default with richer analysis expandable within each module. This implements the shared foundation and Dashboard only. The existing QA tour remains at Stage 2; neither the new appearance nor later modules are implicitly approved.

## Delivered

- Eight existing Visuals cards retain their metric roles and grid placement: income/expense trend, savings rate, expense composition, top outflows, income streams, net cash flow, capital allocation and resilience indicators. The date/KPI band, Bank/My360 scope controls, Data/Visuals selection and existing actions remain.
- Coordinate-defined SVG donuts/pie, a segmented gauge, ranked bars and refined Chart.js trend/net/radar presentations use RR theme shades. All monetary details use formatINR; counts and percentages keep their own units. Labels and exact values are accessible through expandable details, with source-report links.
- Data adds a compact two-series cash-flow strip and monthly commitment coverage indicator, using the existing displayed amounts. Existing tables, records, forecasts and actions remain.
- Explore your cash flow lazily mounts a reconciled income-to-net waterfall and a daily-entry heatmap. Long ranges show a clearly labelled trailing 366-day activity window. Closing analysis unmounts it; closed chart details do not build hidden value tables.
- No invented showcase figures fill empty categories. Category and merchant tails remain explicit; a real Other category cannot collide with the combined remainder. Fees on income, expenses and transfers count once, matching existing cash-flow rules.
- Capital allocation counts each positive non-credit account once. Vault earmarks are not added again as assets or exposed as proportions; protected savings remain accessible through the existing Vaults page. The protected radar factor is unavailable rather than revealed or invented. Existing applicable resilience formulas are disclosed and retained.
- Privacy removes chart geometry, legends, tooltips and exact-value panels, rather than leaving readable data behind a visual blur.

## Motion and data integrity

Chart bodies declare data-rr-chart-owned. PageMotion still owns outer entrances/headings but skips internal shapes and progress fills. Native bodies mount on actual viewport intersection, not an offscreen warm-up margin. Native gauge sweep and compact-bar growth use CSS; numeric counters remain isolated. Composition morphs cancel stale frames and settle when hidden/reduced motion applies. Chart.js retains its native entrance/update owner. The 650ms theme reveal is untouched.

Successful range metadata identifies retained figures while a newer range loads. Cancelled responses cannot overwrite newer choices. Failed ranges show Unavailable and Retry, with stale charts, tables, expanded analysis and source links gated. Failure does not become a valid zero-finance result. My360 rebuckets retained records using their successful range while pending.

## Preservation and changed files

Restore point: design-backups/dashboard_before_forma_20261024. Its ten source/test/config file hashes were reverified; the pre-change built dist is also saved. index.css, theme tokens, dependencies, shared counter/motion math and chartMotion remain byte-identical to that checkpoint.

Modified source: src/screens/Dashboard.tsx, src/components/dashboard/VisualIntelligenceGrid.tsx, src/components/motion/PageMotion.tsx. e2e/readiness.spec.ts adds/updates targeted checks.

Added source: src/lib/dashboardVisualModel.ts; src/components/visuals/VisualPrimitives.tsx, visualPalette.ts, visual-primitives.css; src/components/dashboard/DashboardAnalysis.tsx and ExpandableDashboardAnalysis.tsx. Added financial test: supabase/tests/dashboard_visuals.test.mjs.

For rollback, restore these scoped modified files from the checkpoint and remove only the listed new feature files after checking references. Rebuild/sync the application afterward. Do not reset the dirty worktree or financial records.

## Validation

- Production build, application/E2E TypeScript, targeted lint, visual-model reconciliation tests and existing cash-flow/insights math checks passed.
- Thirteen distinct targeted production checks covered desktop/mobile layouts in both themes, normal/reduced motion, visibility timing, refresh identity, Data/Visual replay, privacy, empty data, protected vaults, negative flow, failed range/retry and latest-request wins. The final eight directly affected checks passed again after deferring closed detail tables.
- The isolated 10,000-entry, three-year fixture paged successfully, retained exact totals and bounded the activity grid. Test backend evidence recorded no financial writes.
- Screenshots in .qa-checkpoints/forma-*.png were inspected for both themes and widths. Responsively's live connected-account desktop1440/mobile394 previews rendered all eight cards, the segmented gauge and chart canvases with no document horizontal overflow. Both previews are left on Visuals in the 50% Grid layout. These are browser previews, not physical-device evidence.
- Production benchmarks used the preserved source and the new build, three samples per width. Desktop Data-return median was493ms before/471ms after; mobile408ms/478ms. Mobile sampled frame-gap p95 median was216.7ms/200ms. Cold view-switch timings varied widely on the shared host; these measurements support bounded-work checks, not a universal frame-rate or device-speed claim. Chart comparisons during counters remained0 and colour reads during the scroll check2. Raw samples: .qa-checkpoints/forma-production-benchmark-{baseline,current}.json.
- npm run build, npx cap sync android and Gradle assembleDebug succeeded. APK: android/app/build/outputs/apk/debug/app-debug.apk. Redmi was absent from adb devices; installation and physical WebView verification remain pending.

No backend migrations, new tracking, public deployment or wider-module rollout was performed. User inspection of this completed batch is the next gate.
