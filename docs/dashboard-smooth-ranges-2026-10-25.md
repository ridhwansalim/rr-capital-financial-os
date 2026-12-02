# Dashboard period responsiveness, chart motion and adaptive packing

Latest layout decision: the user subsequently requested fixed desktop middle rows. `docs/dashboard-fixed-middle-rows-2026-10-25.md` supersedes independent-height packing below; hero/Schedules and mobile sizing are preserved. Chart motion and the range cache remain as documented here.

## Subsequent correction: full-width Schedules

The user's08:37 screenshot showed that placing Schedules in the shorter stack still left a large unused region beside it. Schedules now spans the complete ledger width below the ends of both stacks, in Flow and Saving Pace alike. Its existing responsive two-column entry layout is used on wide desktop. This supersedes the shorter-stack placement described in the original implementation below. The four ledger cards still keep their natural heights; the chart motion and period loader are unchanged. Restore point for this correction: `design-backups/dashboard_before_fullwidth_schedules_20261025` (hook and affected test file, SHA-256 verified).

Correction validation: populated12-account/12-Chitti regression passed for full-width placement and two-column entries in Flow and Saving Pace. Production responsive checks passed in both themes at1440/1024/768/390; dark passed its isolated rerun after a pre-dashboard workspace loading timeout. TypeScript, hook lint, production build, Capacitor sync and APK assembly passed. Updated APK15369133bytes at08:46. Final ADB check showed no devices. Screenshots: `.qa-checkpoints/fullwidth-schedules-{flow,saving}.png`.

Both Data and Visuals now share `useDashboardRange`, separate from account, membership, EMI, Chitti and recent-activity loading. Changing dates no longer repeats those unrelated requests or waits for them before fetching chart transactions.

The hook keeps up to six completed snapshots in component memory, scoped to owner and financial-data revision. A completed superset serves narrower dates locally, with India-date bucket generation and timestamp-based filtering. It warms the current year (including the full last-30-day preset near New Year) after foreground work settles. Financial-change events and Retry invalidate the cache. Unmount/date changes cancel superseded requests. There is no persistent history cache, financial write or cross-account sharing. Cold, uncached ranges still require network responses and retain explicit loading/error/retry presentation; no fabricated or relabelled stale figures are introduced.

Preset buttons respond on primary touch/pen pointer-down; click remains for mouse/keyboard support. Cached ranges update without additional transaction or account-summary requests. The Data period totals and table count to the new figures over750ms, matching chart transitions; hero counters retain their established timing.

## Motion and inspection

- `useChartMorphValues` owns isolated, cancellable750ms ease-out interpolation. It continues from current displayed values on interruption, matches composition categories by label, settles offscreen/hidden charts, and honours reduced motion. No animation frame state is added to the dashboard parent.
- Data trend uses consistent64-point sampling per series so ranges with different daily/monthly bucket counts can morph between paths. The exact table remains unchanged. Pointer and keyboard inspection reveal animated INR details.
- Savings gauge sweeps through intermediate segment values rather than changing all segment opacities at once. Signed savings percentages and zero-income semantics remain intact.
- Doughnuts/pies support direct slice hover/focus and touch/keyboard selection, lift the active slice, dim others, and show fading details. Existing legend interaction is retained.
- Ranked bars dim peers and reveal animated hover/focus details. Chart.js line/bar/radar keep750ms data animation and gain eased active-state/tooltips. Expanded waterfall geometry interpolates and supports hover/focus emphasis; activity cells transition colour and lift on hover.
- Privacy still unmounts sensitive plot geometry and details. Main theme tokens were not changed.

## Layout

Wide Data containers use measured, one-pixel grid rows with independent card heights. Schedules goes immediately below the shorter ledger stack: under Exposure in the tested Flow fixture, and under Recent activity in Saving Pace. ResizeObserver responds to actual card-size changes, with coalesced DOM writes and no React frame loop. Narrow layouts keep a single reading sequence and automatic table/list scroll chaining. All existing cards and actions remain.

## Restore and evidence

Restore point: `design-backups/dashboard_before_smooth_ranges_20261025/manifest.json`. Seven original source/test files are SHA-256 preserved. To roll back only this batch, restore those files and remove its three new hooks: `useDashboardRange.ts`, `usePackedDashboard.ts`, `useChartMorphValues.ts`. Rebuild afterward; do not reset unrelated work or financial records.

Eleven distinct targeted browser checks passed across the implementation: responsive light/dark layout at1440/1024/768/390; both-theme visual families/privacy;10,000-entry three-year/latest-request behaviour; failed range/retry; bounded chart/colour work; touch/cache behaviour in both views; direct slice/trend inspection; adaptive Flow/Saving Pace placement; and actual intermediate trend/gauge geometry. The final focused motion check recorded ten distinct gauge states between97.5% and57.5%. It explicitly centres the lazy gauge in the viewport before sampling; offscreen charts deliberately settle immediately.

The cache test blocks new transaction requests after loading the year and verifies all four presets in both presentations with zero transaction or financial-summary requests. Performance checks retained zero chart-prop comparisons during counters and two canvas colour reads during the scroll sample. These are bounded-work checks, not a physical-device frame-rate claim.

Application/E2E TypeScript, targeted new-code lint, cash-flow aggregation, visual reconciliation and directional exposure checks passed. Screenshots: `.qa-checkpoints/smooth-layout-{flow,saving}.png`.

`npm run build`, `npx cap sync android`, and Gradle `assembleDebug` passed. APK: `android/app/build/outputs/apk/debug/app-debug.apk` (15369086bytes at07:04 on2026-10-25). Final ADB check had no devices; installation and physical Redmi inspection remain pending. Localhost remains available. User approval of this dashboard batch is pending; do not advance the QA tour.
