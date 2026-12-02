# Forma-inspired visuals across RR Capital — consultation proposal

Status: user approved the recommended direction on 2026-10-24: compact charts visible by default, with richer analysis expandable within each module. Begin the shared foundation and Dashboard batch; wider rollout follows the agreed reviewed phases. See forma-visuals-first-batch-brief-2026-10-24.md.
Date: 2026-10-24.

The user likes all Forma graphs, chart motion, entrances, transitions and smoothness. They requested consultation with the existing “Orchestrate synchronized UI QA | financial-os” agent, a broad replacement/addition proposal, and discussion before authorizing changes. Preserving current RR Capital themes is an existing requirement. This document changes no application source, financial records, build, APK, deployment or QA-tour checkpoint.

## Consultation evidence

REA thread: 01a16892-fa37-7841-9ac8-d69f46201265.
QA agent: 01a11e5f-0728-79f1-bcf3-26845ab94103.
QA agent inspected Forma catalogue/renderers and RR screens, delivered four consultation messages and confirmed no code/build/APK changes. Its first attempt was interrupted by model capacity; a resumed consultation completed. A second exchange explicitly confirmed the recommended arrangement and single-animation-owner requirement, and identified calculator period-series derivation as additional work. Recommendations below combine source inspection and those replies. Final user scope remains undecided.

Forma source: E:\GitHub\vessa-prototype\dist; 88 labelled studies, 28 families. The corrected coordinate-based pie/donut paths, connected LO.05 ribbons and ST.02 accuracy dial are the visual references. RR source inspected includes Dashboard, VisualIntelligenceGrid, Accounts, AccountDetail, Reports, Budgets, Goals, Vaults, Debts, Customer360, Chittis, Calendar, FinancialHealthScore, Calculators and shared motion/theme helpers. No production financial dataset was queried for this proposal.

## Recommended overall arrangement

Use the full visual vocabulary as a reusable React toolkit, then place each visual where its data and meaning fit. Seek broad coverage across the application, replacing weak existing visuals and adding useful analysis. Do not interpret the 88-study catalogue as a requirement for 88 simultaneously mounted graphs or arbitrary filler metrics.

Retain Dashboard Bank360/My360 and Data/Visuals choices. Data remains useful for exact amounts, account operations, lists, schedules and actions, gaining compact summaries and progress indicators. Visuals contains the fuller analysis. Other financial modules get a compact summary and expandable detailed analysis where appropriate; avoid inventing a second navigation system or replacing operational tables with charts. Critical balances, due dates, warnings and actions stay visible.

Use current RR typography, palette, card/glass styling and established layout as the starting point. Transfer the visual forms and motion, not Forma's studio/inventory sample content or its page identity. Optional larger layout changes require a separate explicit choice.

## Existing Dashboard replacements

There are eight existing chart cards plus a summary/date band. Preserve their information, scopes and functionality when changing their presentation.

- Cash flow trend: Forma AN.01-style income/expense area or line series, exact data-point tooltips and shared date range. Smooth curves must not create misleading overshoots or invented intermediate observations.
- Savings rate: AN.02 segmented gauge, with exact percentage and explanation. Negative or above-range values remain explicit even if a dial has bounded geometry.
- Expense breakdown: AN.03/ST.04-style aligned donut with readable amounts and legend; preserve category semantics.
- Top outflows: AN.04 ranked horizontal bars and source-entry drill-down.
- Income streams: improved pie/donut with visible categories, totals and accessible alternatives.
- Net cash flow: AN.07-style bars that clearly distinguish positive and negative periods.
- Liquid capital allocation: readable composition donut/stack or an improved existing polar chart, with unlike asset/liability quantities kept separate.
- Financial resilience: AN.08 radar based only on disclosed existing factors. Preserve factor definitions and scale semantics.

Candidate additions: income-to-net waterfall, daily activity heatmap, obligations-versus-cash bullet, and goal/budget mini-progress. Keep the current compact dashboard arrangement as the initial constraint; expandable analysis can accommodate additional depth.

## Module opportunities

1. Accounts and account detail: balance KPI cards, truthful account sparklines where complete history supports them, liquid/reserved allocation, credit-headroom bullet bars, shared-limit pool indicators and billing-cycle progress. Preserve overdraft and over-limit states. Count each shared credit pool once. A recent-200-entry loader cannot establish a full lifetime balance curve without additional data work.
2. Transactions, Ledger and Activity: daily inflow/outflow bars, activity heatmap, category composition, timeline and small per-account summaries. Charts filter or link to the exact existing records. Retain search, editing, pagination and full amounts. Distinguish transfers, spending, income and fees using the existing rules.
3. Budgets: spent/available/rollover bullet bars, remaining/overspent indicators, cumulative spending-versus-plan pace and category comparison. Preserve negative remaining values and actual rollover calculations.
4. Savings goals: target rings, progress bullets, dated contribution trend and milestone timeline. Goals already have targets, dates and contributions. Expected pace is explicitly a plan; it is not a guaranteed forecast.
5. Savings vaults: reserved/spendable balance cards, allocation donut and movement timeline. Use progress rings only when a real target is configured. Preserve vault verification, masking and exclusion-from-liquidity behavior; never reveal a secret vault through chart proportions or accessibility text.
6. Debts and IOUs: two-sided owed/owing balance cards, counterparty exposure bars, settlement timeline and paid/remaining progress where supported. Aging buckets require actual due dates. Age since record creation is not proof of overdue/default. Preserve settlement and consent states.
7. Chittis and installment schedules: paid/remaining segmented progress, contribution bars, payout marker, due-date calendar and actual-payment timeline. Preserve payout/fee/prize distinctions. Detailed punctuality needs dated payment/occurrence history; aggregate months_paid alone is insufficient.
8. Calendar: payment-intensity heatmap, monthly scheduled-obligation bars and upcoming-due timeline. Maintain current pay/edit controls and distinguish scheduled, paid, missed, upcoming and pending states using authoritative data.
9. Contacts and Customer360: exposure profile cards, two-sided balance visual, relationship timeline and sortable exposure table. Amount/frequency scatter is an optional deeper view, subject to complete comparable data. Existing bounded history must be labelled or extended before making all-time claims.
10. Reports: improved interactive category donut, expense treemap, income/expense bars, cumulative net line and waterfall. Use the existing paged date-range loader; chart selection synchronizes with report filters and source entries. Tree areas and pie slices must represent non-negative comparable parts of a defined whole.
11. Financial health: ST.02-inspired needle gauge and clear factor bars/radar using the existing disclosed score and eligibility logic. No invented risk or creditworthiness score. A missing/inapplicable factor is not silently displayed as zero.
12. Calculators: principal/interest donut, amortization/remaining-balance series, standard-versus-extra-payment curves and contributions-versus-growth area. The donut is directly supported by current totals; the existing functions return aggregate outcomes rather than monthly series. Curves require deterministic per-period schedules derived from the same formulas, reconciling with current totals, rather than interpolating endpoints. Cover zero interest, final partial payment, extra payment zero, non-amortizing inputs and current term limits. Keep fixed-rate/monthly-contribution assumptions and projected-versus-actual labels explicit.
13. Shopping lists: expected-cost totals, item-completion progress and planned-cost distribution. Checking an item does not create a payment or prove actual spend; keep this distinction visible.
14. Notifications, approval/review and offline queues: status summaries, genuine lifecycle steppers and optional grouped queue boards. Moving a card must not approve a financial action. Completion rate is not parsing accuracy without ground truth. These visuals support review, not extra clutter in every settings/auth/form screen.

## Advanced families and data gates

All 28 Forma families can inform the reusable toolkit; actual product placement depends on a defensible metric and complete enough data. Funnel, cohort, risk matrix, scatter and bin-map studies are candidates only where a real pipeline, cohort definition, measured risk dimensions or bounded status grid exists. Do not invent financial events merely to display a chart type.

Connected flow/Sankey-style views require explicit conserved edges and stocks, with opening/closing cash and transfer rules as appropriate. Do not derive historical flows from current balances. Income minus categorized expenses equals net only when categories partition the same approved expense total; debt payments and vault transfers must not be subtracted again. Planned and actual flows need separate labels.

Historical net worth and balance charts require complete ledger coverage plus opening-balance anchors or reliable snapshots. Current balance interpolation is not history. New snapshots, backend aggregation, new tracking and forecasting are separately approved work, not silently included in a visual migration. Existing loaded date histories may support simpler truthful charts immediately.

## Motion contract

- Preserve smooth staggered card entrances, subtle heading reveal, numeric count-up, line/path draw, area reveal, bar growth, ring/pie sweep or segment appearance, progress fills and needle sweep.
- Keep RR's existing 650ms circular theme reveal and current theme colors. Theme transitions update every chart's palette coherently without stale text, flash or misaligned geometry.
- Rebuild components as React primitives. Do not import Forma's DOM hydration, global listeners, table store or global RAF registry into React.
- Give each visual one motion owner. RR PageMotion currently scans SVG paths/circles and progress-like elements; native chart animations must be excluded from duplicate page-level shape animation. Page/card entry and chart internals may coordinate without fighting over transforms, dash patterns or opacity.
- Keep coordinate-defined composition paths, labels and dial pivots stable across widths, zoom, resize and theme changes. Inherit the lessons from the corrected Forma donut positioning.
- Animate visible charts on deliberate page/view entry; do not restart all charts on a counter tick, tooltip hover or ordinary data refresh. Animate legitimate changed values smoothly and preserve the existing Data/Visuals replay behavior.
- Cancel obsolete work on route/date/theme changes; the latest selection wins. Pause hidden work, clean up observers/RAF and respect reduced motion with immediate readable final values.
- All normal-mode effects remain part of acceptance. Do not remove motion, glass or transitions as a performance shortcut without discussing it with the user.

## Performance and correctness acceptance

Use small isolated counters, stable memoized aggregates/configs, route-level deferred code and visible-first mounting. Keep already-mounted visible-page charts stable while scrolling. Bound point/mark counts for dense histories, while retaining exact original totals, extrema where important, tooltips/source entries and exports. Share cached authorized data instead of adding a separate network fetch for every chart. Preserve post-write freshness, ownership and sign-out boundaries.

Record a baseline and compare production desktop, mobile web/PWA and real Redmi WebView for scroll, page/view switching, theme switching, many simultaneous cards and repeated filter changes. Measure long tasks, frame/input timing and rerender/network work; do not promise a universal frame rate without measurements. Current approved performance work must not regress.

Check empty, loading, error, single-point, zero, negative, over-target, large-INR, long-name and long-history cases. Preserve exact INR formatting, date/time rules, ownership scopes, privacy across geometry/tooltips/labels/tables/exports, keyboard/touch access and accessible text alternatives. If data is absent, provide a truthful empty state; synthetic showcase figures belong only in an explicitly labelled demo.

## Proposed rollout and approval

1. Agree on app-wide coverage, where chart summaries live, privacy/data semantics and the motion contract; inventory existing visuals and preserve exact restore points before edits.
2. Implement the reusable visual/motion foundation and replace Dashboard charts; validate desktop/mobile/device and financial outputs. User inspects the first real-data batch before broad propagation.
3. Expand Accounts, Budgets, Goals, Vaults, Chittis and Calendar using existing supported data.
4. Expand Debts/Customer360, Transactions/Ledger, Reports, Financial Health, Calculators and the useful operational summaries.
5. Consider data-dependent historical, flow, cohort and specialist analyses separately. Optional additional tracking/backend work needs explicit scope approval.

Each batch has a before/after visual/motion review and performance/correctness check, preserving restoration options and the QA agent's existing tour state. Deployment/APK changes follow the eventual explicitly agreed rollout; no such action is authorized by this consultation.

Approved direction: broad application coverage with compact always-visible summaries and expandable analytic depth, full motion fidelity, RR identity retained, current data first, advanced data work separately scoped. User approval authorizes sending the first implementation brief to the existing QA agent. This is not final visual acceptance of an implemented batch or authorization for unrelated backend work or public deployment.
