# RR Capital: compact Data and Visuals dashboard proposal

Prepared 24 October 2026 for user approval. **Proposal only: no application, theme, financial data, dependency, build, APK or snapshot changes have been made.**

## Short approval brief

Approve one responsive compact layout, preserving the current RR Capital appearance and all features:

- **Wide Data, 12 columns:** Snapshot **6** / Commitments **6**; Cash Flow **7** / Accounts **5**; Activity **7** / Exposure **5**; Schedules **12**, with two columns of existing schedule previews where each entry has at least 400px.
- **Wide Visuals, 12 columns:** Trend **8** / Gauge **4**; Expense **4** / Top Outflows **4** / Income **4**; Net Flow **4** / Allocation **4** / Resilience **4**. All eight charts remain. Use this only at **1120px or more usable grid width**, not merely viewport width.
- **Spacing:** **16px** desktop/tablet grid gaps, **12px** phone gaps; **16px** card inset, **18px** hero inset; retain current radii, colors and glass. Use **240px** desktop Trend/Gauge chart wrappers and **220px** other chart wrappers. Heights grow for wrapped headings, legends and exact financial values; no fixed-height clipping.
- **Tablet, 720–1119px usable width:** paired chart cards; Data Cash Flow, Activity and Schedules full width, with Snapshot/Commitments and Accounts/Exposure paired where readable. Stack pairs if their minimum readable width cannot be met.
- **Phones, below 720px usable width:** one card per row, existing reading order, unchanged sticky scope/presentation/date controls and bottom-navbar clearance. From/To stay together; summary amounts become two cells plus a full-width Net when needed. Lists alone scroll and continue chaining to the page.
- **Preserve:** both 360 scopes, every existing subview/filter/link/metric/chart/tooltip/preview limit, exact INR formatting/calculations, privacy, theme switching, approved animation timing, isolated counters, lazy charts and throttled contrast checks. No new dependency, query, data or theme change.

**Approval requested by the receiving QA agent:** core layout above only. Outer-frame removal, density preferences, new expand controls and different data limits remain optional and excluded. No implementation until the user approves. The detailed sections below explain the sizing tradeoffs and validation criteria.

## Recommendation

Keep RR Capital's current visual identity and give both presentations a consistent, compact grid. Use space more deliberately: wider operational lists, aligned header/filter bands, fewer redundant vertical margins, and three balanced rows of charts on a wide desktop. Keep readable text and usable controls; let content grow when it needs to.

The main benefit is greater information density with the same features. Do not apply a miniature scale to the entire dashboard, hide sections, or make every chart enormous. Preserve the warm palette, executive dark cards, current light/dark colors, liquid glass selectors, theme reveal and approved animation timing.

This is based on the current source, not a fresh manipulation of the user's open QA windows. Dimensions below are proposed design targets, not measured screenshots of an implemented result. Browser/device validation happens only after implementation approval.

## Current layout, verified from source

- `Dashboard.tsx` uses a 12-column Data grid from the existing `md` breakpoint (768px viewport), with a final CSS gap of **20px**. Its desktop rows are Household Snapshot **6** / Commitments **6**; Cash Flow **8** / Accounts **4**; Recent Activity **8** / Counterparty Exposure **4**; Schedules **12**. Thus the two operational lists at the right receive one-third of each row, even at medium desktop widths.
- Data's outer grid uses `items-start`. The nested ledger rows use `items-stretch`, but the Accounts card is inside a wrapper that does not itself make the card fill the row. Existing list caps are Accounts **300px**, cash-flow table **256px**, Recent Activity **256px**, Counterparties **224px**, Schedules **256px**. These are maxima for scroll regions, not universal card heights.
- Both hero cards have a **300px minimum**, not a fixed height. Bank Snapshot has its own approximately **17.6px** padding; other hero/card padding varies between 16px, 20px, 21.6px and 24px depending on selector/breakpoint. My360 conditionally contains credit utilization and up to three joint-account previews, so it legitimately needs more room than Bank360.
- Visuals has a suite heading/report action, a sticky quick-range selector, and then a separate From/To + Income/Expenses/Net band. It uses one column, two columns at `sm` (640px), and four grid tracks at `xl` (1280px). On wide desktop: Trend **3 tracks** / Savings Gauge **1 track**, followed by three rows of two half-width cards: Expense/Top Outflows, Income/Net, Allocation/Resilience. There are **eight charts** in **four rows**.
- Visual chart wrappers declare **250px wide**, **220px standard**, **190px gauge**. Up to 420px, generic chart height becomes 200px and wide becomes 225px; the later generic rule also affects the gauge. Cards add 16/20px padding and a heading band. The wide desktop Trend/Gauge pair therefore has different canvas heights inside a stretched grid row.
- No `.visual-story-row-*` classes are applied to the eight current chart cards. Existing historical CSS row rules should not be treated as the actual placement contract.
- Global dashboard title styling can reach **48px**; the selection capsule has a 20px bottom margin. The page shell adds as much as 40px horizontal padding; Visuals then adds its own 16/24px suite padding before each chart adds another 16/20px. The compact proposal should address this accumulated spacing locally, without changing unrelated screens.

Source anchors: `Dashboard.tsx` around lines 537–645 and `HouseholdSnapshot` around 650–690; `VisualIntelligenceGrid.tsx` around 157–172 and 274–327; `index.css` around 429–470, 1070–1150, 1450–1579 and 1846–2116; `visual-intelligence.css` for chart wrapper sizes.

## Shared responsive rules

Base breakpoints on the **available width of the dashboard/grid**, after page/suite padding, rather than assuming viewport width equals chart space. A named CSS container scoped to the dashboard can express these rules without JS width measurements or global shell changes.

- **Wide layout:** at least **1120px of usable grid width**. Typically available on the existing 1440px desktop preview. Data uses 12 tracks; Visuals uses the mapping below. At the threshold, three equal chart cards are approximately `(1120 − 32) / 3 = 363px` wide before internal padding.
- **Middle layout:** **720–1119px usable width**. Two tracks for ordinary cards; Data's Cash Flow is full width because it has a table and multiple control bands. Avoid the current very narrow 8/4 pair simply because the viewport crossed 768px.
- **Narrow layout:** below **720px usable width**, one full-width card per row. This includes the current 393px phone preview and Redmi portrait. There is no two-column mini dashboard on a phone.
- Use **16px grid gaps** on middle/wide layouts and **12px** on narrow layouts. Use **16px card padding**, allowing **18px** for the two heroes. Keep current **22px desktop card radius**, corresponding existing mobile radius, border, glass, shadow and color tokens.
- Within a card: 8px between closely related blocks, 12px between controls and content, 16px between distinct sections. Header bands align to a common baseline but may wrap naturally.
- Keep dashboard mode/scope selectors at their current location, with their sticky behavior, liquid appearance and contrast handling. Retain existing sticky offset ownership. Shorten the gap *after* the capsule to **12px**; do not move it underneath the header or combine its four controls into a new navigation design.
- Keep title, eyebrow, description, icon and PageGuidance. Propose a **36px desktop / 30px phone title** using the existing display face, with 12px separation before the selectors. Scope these size/spacing overrides to `.dashboard-editorial`; leave `PageHeader` and the global font system unchanged.
- Preserve the current mobile bottom-navbar/FAB safe-area clearance. Do not count that functional space as expendable whitespace.

## Data: recommended row and span mapping

### Wide layout: 12 tracks

1. **Household Snapshot 6 / Commitments & Liquidity 6.** Preserve their executive dark surfaces, all subviews and all values. Keep the two halves at equal width.
2. **Cash Flow 7 / Accounts 5.** The table still has a majority of the width; the account list gains room for names, badges, pool diagnostics and complete INR values. Accounts should fill its containing row as a flex card instead of sitting as a short card inside a tall wrapper.
3. **Recent Activity 7 / Counterparty Exposure 5.** Give counterparty names, both totals, filters and signed balances enough width. Retain Activity's fee summary, filter set, ledger links and Show More action.
4. **Schedules 12.** Keep the monthly total and Calendar action. Lay the existing EMI total, Chitti total and share-of-liquid summary across three aligned cells on desktop. Inside the existing scrollable list, arrange the current eight preview entries into **two equal columns**, in row-major reading order. Each entry retains its progress, remaining estimate, Chitti prize state, paid contribution, next occurrence, installment and module links. The list can scroll vertically as it does today.

An intentional full-width Schedules card remains useful: its entries have much more metadata than a simple account row. Two columns use its width; forcing it into a third-width tile would create dense wrapping rather than useful compactness.

### Middle layout

1. Household Snapshot / Commitments, one track each, **only where each is at least 352px wide**. If My360's full currency values or joint/credit detail cannot fit without squeezing, stack that pair; do not silently omit conditional content.
2. Cash Flow spans both tracks.
3. Accounts / Counterparty Exposure, one track each.
4. Recent Activity spans both tracks.
5. Schedules spans both tracks, using one-column entries until its list itself can support two entries at least **400px** wide.

Keep DOM order and keyboard/screen-reader order in agreement with the rendered rows. Responsive reordering should be explicit and bounded; do not use dense packing or masonry that unexpectedly relocates important cards. If reproducing the middle mapping would require risky DOM/state ownership changes, retain the wide row-pair sequence but stack each pair; getting readable widths matters more than filling a gap.

### Narrow layout

Keep the existing meaningful sequence: **Snapshot → Commitments → Cash Flow → Accounts → Recent Activity → Exposure → Schedules**. Retain all subviews. Monthly Buffer's forecast may stay two columns where its exact values fit; stack individual value cells when they do not. No horizontally scrollable top-level cards, three-card KPI mini rows, or carousels.

### Data sizing and overflow policy

- **Heroes:** remove the arbitrary 300px floor only if it creates empty space in the relevant subview; size to content. A Bank360 card pair may naturally land around **360–420px** with current content. This is an expectation, **not** a fixed maximum. My360, explanatory coverage states, negative/crore values and larger text may make either card taller. Preserve the full hero; do not put the whole hero inside a scroll panel to force it into a 300px box.
- Inside My360, place credit utilization and the joint-account preview side-by-side **only when each subpanel can remain at least 240px wide**. Otherwise keep their current vertical sequence. This reduces avoidable stacking on wide screens without deleting either section or changing the HouseholdSnapshot counter boundary.
- **Cash Flow / Accounts:** aim for an aligned **420–480px total row**, depending on controls and data, with a nominal **240px table/list viewport**. These are starting targets; a wrapped header or complete currency values must grow the row rather than clip it. For small/empty lists use natural height, not a forced 240px empty scrolling well.
- **Activity / Exposure:** aim for roughly **360–420px**, with a **224–240px scroll body**. Use a shared header/filter band and let additional exposure totals account for its extra header height. Do not force the bodies to have identical heights if their different fixed content would then overflow.
- **Schedules:** aim for a **240–280px scroll region** after its summary. Since entries may need multiple metadata lines, do not impose a single fixed row height. Desktop two-column rows grow to the taller entry; mobile uses one column.
- Preserve every currently accessible row and existing preview policy: 25 recent entries after the current Show More action, current account/counterparty collections, top budget/savings rows and eight schedule previews with their navigation. **Do not lower slice limits to fake compactness, and do not expand preview limits as an unapproved feature change.**
- Card headers, totals, controls and footers remain outside their scrollable body. Keep `min-width:0`, `min-height:0` at the correct flex/grid boundaries. Only the current table/list areas scroll. Preserve ordinary vertical edge chaining (`overscroll-behavior-y:auto`) and sticky table headers; never apply fixed height plus overflow to the entire dashboard or every card.

## Visuals: all eight charts, three desktop rows

### Wide layout: 12 tracks

The summary/date band spans **12**, followed by:

1. **Cash Flow Trend 8 / Savings Rate Gauge 4.** A clear primary time series with a supporting gauge; the gauge has a third of the row instead of the current quarter. Give both chart wrappers **240px** initially so there is no 60px canvas-height mismatch inside the pair.
2. **Expense Breakdown 4 / Top Outflows 4 / Income Streams 4.** Outgoing and incoming sources become one coherent comparison row. Give the three chart wrappers **220px** each, including their legends. They need about **280–300px total card height**, depending on actual heading/legend wrapping.
3. **Net Cash Flow 4 / Liquid Capital Allocation 4 / Financial Resilience 4.** The remaining three charts use **220px** wrappers. Preserve their chart types and the current calculations; do not substitute a ring, score or gauge for an existing chart just to fit it.

If titles, six-category legends or exact amount labels cannot fit a 363px card at the lower wide threshold, fall back to the middle layout for that width. The gate is readability, not achieving exactly three rows at all costs.

### Middle layout: two equal tracks

Use four complete pairs: **Trend / Gauge**, **Expense / Top Outflows**, **Income / Net**, **Allocation / Resilience**. All eight are present without an oversized last orphan. Use **240px wrappers** for Trend/Gauge and **220px** for the rest. At the 720px usable-width threshold each card is about 352px before padding. The trend retains all points and tooltips; Chart.js may auto-skip axis tick labels as it already does. If the line plot becomes unreadable with the selected real date range, switch to the narrow stack rather than hiding a dataset or shrinking text.

### Narrow layout

One chart per row in the same reading order. Keep all three summary amounts on screen, using **Income / Expenses in two cells and Net full-width beneath** when three exact amounts cannot fit. Do not force long INR values into three tiny single-line boxes.

Use **225px Trend**, **200px Gauge**, and **220px** for doughnut, outflow, pie, net, allocation and resilience wrappers as starting points. On a 393px phone the list of cards will still require scrolling; that is intentional. Preserve plot space instead of reducing every chart to 140px. Allow **240–260px** for a six-category chart when legend wrapping requires it; make that a chart-specific case rather than inflating all cards.

### Summary, controls and repeated framing

- Preserve the Visual Intelligence heading, selected-period meaning, report link, explanatory sentence, sticky quick ranges and both editable dates. At wide widths put heading/report on one line with one compact explanation beneath; use 12px separation before the sticky range row.
- Keep From/To together in a **minimum 270px date group** with 48px minimum field hit area. Place Income, Expenses and Net beside it across the remaining width. Unlike the current `.cash-flow-summary-item > strong` ellipsis rule, allow enough width or a second line for the **full existing formatted amount**. Do not switch to a compact lakh/crore formatter or rounded amounts without separate permission.
- On phones, keep From/To as a full-width pair above the summary. The three amounts may use the two-plus-one arrangement described above; the date inputs and any associated quick-range state remain unchanged.
- Reduce wide Visual suite inset from 24px to **16px**, and use **16px chart padding**. Preserve its outer frame and palette. This removes 8px of nested padding per side, not the suite itself. Removing the suite frame is an optional decision below.
- Align card titles to one 32px heading band with a 12px gap before the chart. Allow two lines for long titles instead of truncating them or shrinking below 14px. Do not use a fixed heading height that clips translated/scaled text.
- Keep visible legends and their values/tooltips. A three-column chart may wrap its legend to two or three lines; do not remove the legend or category solely to save height. Axis tick **density** may adapt through existing auto-skip; underlying points, category collections, filters and tooltip values stay the same.
- Keep the savings-rate center label centered relative to the gauge plot after wrapper changes. Retain negative and out-of-range semantics; a savings percentage is not a universal 0–100 financial-health score.
- Maintain empty-preview disclosure, privacy notice and chart hiding. Empty states use their current meaning; do not manufacture account values to make the layout look fuller.

## Expected change and why it helps

- **Four Visuals chart rows → three on wide screens:** the largest density improvement. A rough wrapper/card arithmetic estimate is **about one 280–320px chart row saved**, before considering heading/legend growth. This is not a measured reduction or a promise that all eight charts will fit within 900px height.
- **Data 8/4 rows → 7/5:** less wrapping pressure on operational lists and amounts, while Cash Flow and Activity remain primary. The cash-flow table must pass exact-value tests at the narrower 7-column size; otherwise retain 8/4 until a safe table layout is approved.
- **20px Data gaps → 16px; mixed card insets → 16/18px:** consistent alignment rather than arbitrary squeezing. Do not change global spacing tokens.
- **Full-width Schedules with one long list → two-column preview where there is room:** uses existing horizontal space without sacrificing metadata or changing data loading.
- **Different Trend/Gauge wrapper heights → an intentional matching pair:** gives the gauge an appropriate slot and removes uneven internal whitespace, without making it bigger than the trend.
- **Large dashboard header and repeated margins → a compact local header:** returns space to actual finance content while retaining every label and control.

## Reading, financial accuracy and accessibility constraints

- Keep primary titles at **14–16px**, list primary text and financial values at **at least the existing 12–14px**, body/secondary text preferably **11–12px**. Existing tiny decorative badges should not become the primary way to read a balance, due date or warning. Achieve density by alignment, not by introducing more 8–9px essential text.
- Preserve Indian grouping, currency, decimals, signs and calculation helpers. Use tabular numerals; reserve space during count-up so animation does not churn column widths. Large signed amounts must wrap as complete, readable values or receive a second value line; never silently clip digits or show an ellipsis as the only balance.
- Let long names wrap to two lines where needed. Preserve an existing truncation tooltip/full-detail link; touch users must also be able to obtain the name through the existing detail destination. Totals and warning labels take precedence over decorative icon size.
- Maintain **44px touch targets** on phones for actionable controls and rows, 12–16px spacing between independent actions where practical, keyboard focus visibility and readable legends. Compact badges can be visually small; their surrounding interactive target should not become tiny.
- Keep privacy masking on every amount and chart surface currently covered. No unmasked tooltip, title attribute or newly exposed summary should bypass it.
- Retain reduced-motion behavior, focus order, screen-reader labels, mobile safe areas and the current liquid control caps. Do not animate layout height on scroll or continuously scale chart canvases.

## Performance boundaries to retain

The approved pass documented in `docs/performance-pass-2026-10-24.md` remains the implementation contract:

- `HouseholdSnapshot` owns its six frame-by-frame hero counter hooks; no lift of animation state back into Dashboard.
- Visual summary/gauge `AnimatedNumber` children remain isolated; no rebuilding or JSON-serializing all chart props on each count-up frame.
- Keep lazy import/prefetch of VisualIntelligenceGrid/Chart.js. Each `Card` retains its 200px IntersectionObserver margin, reserved wrapper space and one-way mounted state. A denser layout may naturally bring more charts into that margin; it must not eagerly initialize all eight from the page root.
- Preserve chart identity, memoization, chart-entry semantics, 750ms visual counter duration, 1.8s hero easing and existing Data/Visuals replay behavior. Resizing and pure data refresh must not remount charts or restart the entire dashboard animation.
- Preserve bounded/throttled contrast sampling for the sticky capsule, range selector, FAB and mobile navigation. Add no scroll-time layout measurement loop, masonry library, new blur layers, canvas screenshots, continuous resize animation or new dependency.
- No new queries, aggregates, pagination policy, account scope, synthetic rows, backend/schema or permission changes. Layout-only work must leave the source-labelled stress dataset untouched.

## Likely implementation files, only after approval

Primary changes should stay within:

1. `src/screens/Dashboard.tsx`: scoped card/grid classes, row spans, header/control arrangement and responsive schedule layout; keep calculations, event handlers and component ownership.
2. `src/components/dashboard/VisualIntelligenceGrid.tsx`: eight-card span mapping, scoped heading bands and chart size variants. Preserve the `Card` lazy-mount logic, original data/config semantics and counter children.
3. `src/components/dashboard/visual-intelligence.css`: chart-grid container rules, intentional per-chart dimensions and local responsive alignment.
4. `src/index.css`: dashboard-scoped header/padding/gap/list-region rules only, including making the Accounts wrapper/card relationship fill the intended row. Avoid global `.app-main`, `.page-shell`, currency-format, palette or theme changes.

`Layout.tsx`, `PageHeader.tsx`, `ThemeProvider`, `LiquidGlassSwitcher`, motion/formatting/data helpers, package files, database and native source **should not need implementation changes** for this proposal. If the implementer finds otherwise, identify the reason before broadening the edit scope. Existing targeted readiness/motion checks may need selector/geometry expectations updated, without weakening behavior/performance assertions.

## Validation after approval

1. Check Bank360 **and** My360 in Data and Visuals, every relevant subview/filter, light/dark themes and privacy on/off. Record geometry at desktop 1440×900, intermediate usable widths, phone 393×852 and actual Redmi WebView. Do not claim device success from a desktop screenshot.
2. Use existing source-labelled three-year/stress data read-only: long account/contact names, negatives, crores, heavy credit/shared pools, 18 Chittis, 30 EMIs, many budget/goal rows, and varied chart categories. Include empty, zero, no-credit, over-limit, invalid/unavailable and unconfirmed states without creating new production-account records.
3. Verify all eight charts still exist, mount near the viewport, retain their instances on return, show the selected scope/range, and preserve full values/tooltips/legends. Keep the prior performance work-budget checks; compare completed interactions if more charts mount earlier due to denser geometry.
4. Verify every list/filter/navigation/report/date action remains, all currently available rows are accessible, only designated bodies scroll, and scrolling chains back to the page at their edges. Check keyboard focus, large text, touch target spacing, screen-reader ordering and bottom navbar clearance.
5. Verify no horizontal overflow and no clipped digit/sign at boundaries and 200% text/zoom. Check sticky selections and quick ranges do not overlap each other or obscure the active control.
6. Verify approved entrance motion, exact settled amounts, no replay on refresh/same-tab click, persisted theme reveal and reduced-motion fallback are unchanged. Build and run the existing relevant checks before any Android build/sync/install that the user authorizes in the receiving QA workflow.

No builds, device installs or browser rearrangements were performed to prepare this proposal.

## Optional decisions, not included in the core recommendation

- **Remove the Visuals outer suite border/frame:** can make cards feel less nested, but changes the current grouping appearance. Core recommendation keeps it and only reduces padding.
- **Add a compact/comfortable preference:** useful only if the user wants a persistent density control. Not required for responsive compact defaults; adds state and another control.
- **Chart focus/expand action:** useful for detailed multi-year inspection but is a new interaction. Current report links and tooltips remain the core navigation.
- **Increase preview limits or replace slices with pagination/virtualization:** separate data/interaction work. Not part of spacing changes.
- **Abbreviated currency display or new KPI cards:** changes information presentation/calculation expectations; excluded unless expressly approved.

## Approval and recovery

Approve the **core compact layout** above before implementation. Optional items require deliberate, separate approval. The existing user-approved restore point is `design-backups/dashboard_before_compact_20261024/`; the requesting agent reports its 382 files and current APK were byte-verified. This proposal did not inspect, edit or recreate that snapshot. Do not use the older `dashboard_v1` as the restoration reference.

After approval, record the small set of files actually changed and validate those against the correct pre-compact snapshot before presenting any restore action. Since the worktree already contains substantial unrelated edits, never use a blanket reset/clean or copy an entire old tree over the project. Restore only the reviewed layout-change scope if the user rejects it; keep financial data, other approved work and the verified snapshot intact.
