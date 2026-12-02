# Forma-inspired RR Capital visuals — first implementation batch

Owner: existing “Orchestrate synchronized UI QA | financial-os” agent, thread 01a11e5f-0728-79f1-bcf3-26845ab94103.

## Authorization

The user approved the consultation direction: “I GOT IT AS PER YOUR ADVICE WE CAN CONTINUE WITH compact charts visible by default, with richer analysis expandable within each module.” This follows the joint proposal and explicitly requested post-approval implementation instructions. Begin work; do not ask the user to approve this same direction again.

Read forma-app-wide-visual-proposal-2026-10-24.md for the agreed module coverage, data gates and motion contract. The first reviewable batch is the reusable visual/motion foundation and Dashboard. After this batch is validated, present it for the user's visual/motion review before propagating to other modules. Approval of the direction does not mark the current QA target or any new visuals as visually accepted.

## First-batch result

- Preserve Bank360/My360 and Data/Visuals and the approved current compact layout and top-toolbar controls.
- Upgrade all eight existing Visuals chart cards using the relevant Forma designs and smooth motion, retaining every metric, KPI/date band, tooltip, scope, legend and source-data relationship. Existing information must not disappear during the redesign.
- Data keeps operational records/actions and exact values. Integrate compact, useful visual indicators into appropriate existing cards; keep additional analysis expandable. Do not mount the whole Forma catalogue on one screen.
- Add useful deeper Dashboard analysis where current data safely supports it, prioritizing a reconciled income-to-net waterfall and daily activity heatmap. Use accessible expand/collapse controls with stable geometry and readable content; collapse must avoid unnecessary chart work.
- Build reusable React chart-card, composition/progress and motion primitives to support the later module phases. Adapt corrected Forma coordinate paths/flow/gauge patterns where relevant; do not copy its global DOM hydration/listeners/RAF store into RR.

## Invariants

- Preserve RR's current light/dark palette, typography, glass, navigation, current approved layout/controls and 650ms circular theme reveal.
- Preserve the liked motion: coordinated staggered entrances, heading reveal, counters, path draw/area reveal, bar growth, pie/donut appearance, progress fill and gauge motion where used. Do not remove effects as an unapproved performance shortcut.
- Each property has one animation owner. Add an explicit chart subtree boundary so PageMotion's SVG/progress scan and MutationObserver cannot compete with chart-native motion; allow the outer card entrance to coordinate separately. Isolate numeric updates, cancel stale work and handle reduced motion with settled final values.
- Preserve authoritative math, INR/date formatting, personal/joint scope rules, transfer/fee/vault semantics, shared-credit deduplication, all action controls and all existing financial records. A waterfall partitions the same approved expense total and cannot subtract transfers/debt/vault movements a second time.
- Preserve privacy across chart geometry, labels, tooltips, accessible text, expanded details and exports. Do not reveal secret vaults via proportions.
- Use existing authorized data and complete enough histories. Do not fabricate balances, interpolate historical net worth, introduce new score formulas or add tracking/backend migrations under this batch. Missing or inapplicable data needs an honest state.
- Preserve existing performance work: memoized stable data/configs, isolated counters, visible-first/deferred chart mounting, no perpetual hidden animation, bounded dense series with exact financial aggregates and safe post-write freshness. Choose renderer per visual, avoiding needless dependency expansion.

## Validation and delivery

Inspect current checkout before editing; it contains substantial existing uncommitted work. Preserve a scoped, verified restore point without resetting other changes, copying secrets or touching financial data. Keep the existing QA tour checkpoint intact.

Run meaningful targeted correctness/motion/interaction checks and the required build/type checks. Inspect screenshots on desktop and phone in both themes; test all chart families used, expanded/collapsed sections, negative/zero/empty/large values, long histories, privacy, date/view switches and repeated theme changes. Verify pie/donut geometry and gauge label/pivot separation after resize.

Compare scrolling, view switching, theme switching and animation work with the current production baseline. Use the previously authorized local web/Android QA workflow; report physical-device validation honestly if Redmi is disconnected. No public deployment, backend changes or unsupported frame-rate claims.

Deliver the first batch with changed-file/restore-point summary, validation results and clear local review steps. Ask for the user's inspection of this completed batch before broad propagation. Later agreed phases cover Accounts/Budgets/Goals/Vaults/Chittis/Calendar, then debt/contact/ledger/reports/health/calculators and useful queues. Data-dependent historical/flow tracking remains separately scoped.
