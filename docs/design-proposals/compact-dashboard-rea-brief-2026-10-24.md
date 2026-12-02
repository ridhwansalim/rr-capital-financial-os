# REA design consultation — compact Data and Visuals dashboards

Requested by the user in existing financial-os thread `01a11e5f-0728-79f1-bcf3-26845ab94103`. Consult the existing REA agent; do not replace it with an unrelated new worker.

## Strict approval boundary

The user wants both dashboard presentations more packed, attractive and well aligned. They explicitly require approval before changes and an exact restore point if they dislike the result. **Consultation/proposal only at this stage. Do not edit any live application code, theme/style files, dependencies, database records or APK. Do not build/install/deploy a redesign. Do not navigate or rearrange their visible QA windows while preparing this advice.** A separate written design proposal, wireframe description or clearly isolated proposal artifact is permitted for review; application implementation is not authorized.

Send your recommendations back to the requesting thread and/or write only `docs/design-proposals/compact-dashboard-rea-proposal-2026-10-24.md` in financial-os. A message to the parent should cite the deliverable path. There is no need to install/configure REA tools or analyze binaries: this is collaboration with the REA agent, with complete source available.

## Authoritative current project

- Workspace: `E:\RR Financial Manager\financial-os`.
- Current localhost5173 is visible in Responsively desktop1440×900 and phone393×852 previews; Android package `com.rrcapital.finance` runs on a physical Redmi when USB is connected.
- Current screens: `src/screens/Dashboard.tsx`, `src/components/dashboard/VisualIntelligenceGrid.tsx`, `src/components/dashboard/visual-intelligence.css`, global `src/index.css`, shared `Layout` and liquid switcher controls. Read current files; old Markdown inventories may be stale.
- Fresh restore point: `design-backups/dashboard_before_compact_20261024/`, with SHA-256 manifest, source/assets/build configuration, built web and current debug APK. Do not modify it. Existing `dashboard_v1` is older and must not be overwritten or mistaken for this snapshot.
- Latest performance pass is approved. See `docs/performance-pass-2026-10-24.md`. Hero counters are isolated in HouseholdSnapshot; chart counters are small children; eight canvases mount near viewport; Chart.js is lazy imported; color contrast is cached/throttled. Preserve these boundaries, animation timing and exact financial formatting/calculations.
- Main brand/theme must stay: existing warm RR Capital palette/tokens, current light/dark choices, executive dark cards and liquid glass controls. Do not transplant Forma/Vessa's branding. Your previous `E:\GitHub\vessa-prototype` may inform motion/hierarchy only.

## Coverage to retain

Bank360/My360 scope and Data/Visuals are dashboard-level selections. Preserve the current sticky selectors, privacy masking, date editing/quick ranges, card interactions, reports/navigation, all data/cards and eight charts plus summary KPIs. No feature, metric or tooltip removed to achieve density. Preserve proper table/list-only scrolling and edge chaining; no horizontal overflow. Keep mobile bottom navbar clearance, accessible type, touch targets and readable chart legends.

Current Data layout has household snapshot + commitments hero row, cash flow + accounts, recent activity + counterparty exposure, and schedules. Visuals has income/expense/net summary/date controls, trend + gauge, expense breakdown + top outflows, income streams + net bars, allocation + resilience. Read source for exact current spans/dimensions before proposing changes.

Large real-account test data is already loaded: source-labelled synthetic datasets with thousands of rows,18Chittis,30EMIs,12vaults, goals/budgets/lists and highly fluctuating values. See `docs/qa-all-module-stress-data-2026-10-24.md`. Design must handle long account/contact names, INR negatives/crores, empty/zero states, many list rows and chart categories; do not fabricate a new backend dataset.

## Desired proposal

Recommend one clear compact-but-readable layout for desktop/tablet/mobile for BOTH presentations. User previously rejected excessive squeezing and arbitrarily oversized visual cards. Reduce dead space through consistent grid alignment, balanced heights, deliberate spacing and chart sizing—not tiny text or hidden features. Include concrete row/span mapping, gaps/padding/min-height guidance and responsive behavior, a before/after change list with justification, preserved elements, performance/accessibility considerations, and the exact files likely to change. Identify optional changes separately so the user can approve deliberately. No code implementation before explicit approval.
