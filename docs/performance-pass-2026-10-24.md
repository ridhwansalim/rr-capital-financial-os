# Scrolling, animation and view-switch performance — 2026-10-24

User identified scrolling/animations and page/view switching as the lagging interactions. This pass preserves the approved theme, glass effects, card layout, financial calculations, number formatting and easing durations. It makes no database changes.

## Changes

- Moved the six hero counter hooks and dependent bar rendering into `HouseholdSnapshot`. Their frame updates now render that card instead of rebuilding the entire dashboard's lists, derived data and chart props.
- Moved the Visuals summary/gauge count-up state into small `AnimatedNumber` children. Chart data/configuration no longer rebuilds each frame of these 750ms count-ups. Existing 1.8s hero easing and Data/Visuals entry replay remain.
- Kept chart card dimensions while mounting canvases only when cards approach the viewport (200px margin). Mounted charts stay mounted while scrolling away, preserving state and avoiding reinitialization on return.
- Split VisualIntelligenceGrid/Chart.js out of the Data dashboard import, with prefetch on Visuals hover/focus and a scoped loading fallback. The Dashboard-specific minified chunk decreased from approximately269.4kB to61.649kB; the deferred chart chunk is209.951kB. This is not a claim that the entire application bundle decreased by that amount. PWA precaching can still fetch deferred assets in the background.
- Cached bounded computed-color luminance conversions and coalesced scroll/resize contrast checks to at most one every50ms. Theme changes also trigger sampling. Automatic light/dark ink remains; expensive per-frame repeated canvas reads are avoided.
- Excluded Android builds, generated web bundles, backups, QA helpers and test artifacts from Vite's dev watcher. APK sync/assembly and backup creation no longer cause unrelated reloads of live web previews. Verified the live dev server restarted and returned HTTP200; subsequent sync/build did not add artifact-triggered reload entries.

## Evidence

The same synthetic browser interaction before/after recorded:

- Chart-prop serialization calls during a KPI count-up:800→0.
- One-pixel color-canvas reads during eight short scroll gestures:192→10.

These are counts of eliminated work, not FPS or latency claims. Final production app TypeScript build and E2E typecheck passed. All seven targeted Playwright checks passed in the final run: theme reveal/persistence; exact counter values without replay on refresh; reduced-motion mobile behavior; all eight lazy charts entering and surviving refresh; repeated desktop/mobile Visuals→Data replay with same-tab clicks stable; performance work budgets; automatic ink adaptation across static dark/light backgrounds. The contrast fixture was corrected to sit above the page background and disable its own CSS color transition; no assertion was weakened to accept incorrect contrast.

Production build, Capacitor sync, Gradle assembleDebug and adb install -r succeeded. On the real Redmi WebView (392×872), a CDP smoke check confirmed current Dashboard-DwmPoZGP.js and VisualIntelligenceGrid-1tFinz1p.js loaded; two canvases mounted initially; all eight mounted/entered after scrolling; final net worth matched after returning to Data; zero page script errors and no horizontal overflow. The check used the actual account with the three-year datasets and made no financial writes. USB connection reset once during setup; the successful check used the re-established transport.

The app is left on Data at the top of the dashboard. Subjective smoothness still needs the user's reinspection. No public hosting deployment was performed. Native checks are evidence that the new build runs, not a measured before/after device FPS comparison.

## Recovery

Exact pre-pass source snapshots: `design-backups/performance_baseline_20261024/`. The backup contains Dashboard, Layout, VisualIntelligenceGrid, AnimatedNumber and Vite config. Restore only this pass's files after checking for later edits; do not reset the entire dirty worktree. Restoring UI code does not remove test data. No rollback was executed.

Further network work (request batching/cache reuse for schedule summaries) was identified but is outside this first rendering pass. No data freshness or ownership protections were changed.
