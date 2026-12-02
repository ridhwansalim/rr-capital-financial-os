# RR Capital navigation and sidebar proposal

24 October 2026. **CONSULTATION ONLY — final user approval required.** Only this proposal document was written. No source, theme, route, preference, data, dependency, build, APK or snapshot changes; no visible QA windows were moved or navigated.

## Recommendation for discussion

Use an **adaptive desktop sidebar/rail, preserve the personalized phone dock, and keep at most one sticky page-control region**. This separates destinations from page views and record filters without changing financial features or RR Capital's theme.

- **768–1599px viewport:** 72px destination rail. Open a 240px labelled sidebar as a temporary overlay; it does not squeeze or reflow the dashboard.
- **1600px and wider:** 240px in-flow sidebar, collapsible to 72px.
- **Below768px:** existing Dashboard + three saved pages + central Add dock, with an All pages drawer opened from the header. Settings stays a header gear.
- Preserve shortcut order, every module, existing palette/type/glass, theme reveal, financial behavior, permissions, deep links and approved rendering boundaries.

## Verified problem and viable options

Current `Layout.tsx` uses a horizontal64px desktop topbar despite the name `app-sidebar`. Mobile uses a56px utility header plus safe area and a separate72px floating dock. Settings is not currently a phone dock item.

Clutter comes from multiple concerns looking like navigation: global destinations, `SettingsPageShell`'s Back to Settings/Move to Navbar row, page-view selectors and card filters. Effective Settings placement changes with viewport capacity, so resizing can add a redundant breadcrumb above an otherwise unchanged page. Moving everything into a sidebar would not solve that distinction.

Three viable options:

1. **Minimal topbar cleanup:** retain the top destination row; add All pages; remove placement breadcrumbs; simplify sticky controls. Least change and maximum content width, but desktop route visibility still depends on horizontal capacity.
2. **Adaptive sidebar + phone dock — recommended:** labelled destinations when there is room, narrow rail/overlay when there is not, and familiar phone shortcuts. Direct module discovery without consuming the compact dashboard's width at1440px.
3. **Drawer-first everywhere:** one All pages button even on desktop. Maximum canvas space, but an extra action for frequent desktop navigation and less route discoverability.

Facts below are source-derived, not newly measured live/device behavior. Current registry wins over stale `docs/navigation-map.md` and historical route descriptions.

## Complete destination grouping

Use shorter **visible** groups derived from the canonical registry; keep existing URLs, module titles, optional-feature flags and legacy `SettingsGroup` keys compatible.

- **Daily work:** Dashboard `/`; Ledger `/ledger`; Accounts `/accounts`; Calendar `/calendar`.
- **Commitments:** Chittis `/chittis`; Debts & IOUs `/debts`.
- **Planning & insights:** Reports `/reports`; Budgets `/budgets`*; Savings goals `/savings-goals`*; Financial wellness `/financial-health`*.
- **Resources & tools:** Savings vaults `/vaults`; Contacts `/contacts`; Calculators `/calculators`*; Shopping lists `/shopping-lists`*.
- **Utilities:** Offline queue `/offline`; Settings `/settings`.

These cover all16 ordinary destinations. Asterisks retain existing optional-feature gating; do not enable anything automatically. **Quick access** lists Dashboard and saved desktop shortcuts first, in saved order; omit duplicate pinned entries from the grouped destination list. The remaining enabled pages always remain reachable.

Notifications `/notifications` retains the bell and unread/approval counts, with a labelled utility entry in All pages. `/accounts/:id` and `/customers/:id` remain entity detail destinations, reached through existing lists/search/deep links rather than generic menu entries; highlight their Accounts/Contacts parent using pattern-aware matching. Do not mistake a detail URL for Dashboard because `findRoute` currently matches exact paths. Public `/auth` stays outside the authenticated shell.

## Desktop and tablet behavior

The sidebar has a64px brand/creator area,44–48px destination rows,13–14px labels, and Settings/sync utilities at the bottom. Its menu body scrolls independently if height is limited. Keep creator access through the brand, and provide a labelled collapse/expand control.

The72px rail shows Dashboard, all saved desktop shortcuts, All pages and Settings. Its shortcut segment can scroll; never delete a saved shortcut because it cannot fit. Icons need accessible names and pointer/focus tooltips, with the full labelled menu one action away. Use existing glass/palette tokens for selection. Do not rotate the horizontal `LiquidGlassSwitcher`: its cap geometry measures x/width and is not a vertical navigation implementation.

A slim64px utility header sits beside the rail/sidebar: toggle or genuine detail breadcrumb left; global search, bell and conditional offline status right. Do not repeat the full page title here and again in PageHeader. Keep the existing desktop bottom-right Add menu and its Transaction, Debt/IOU and Split a Bill forms; no duplicate sidebar New menu.

At768–1599px, expanding the240px sidebar overlays the page rather than pushing it; close after route selection. At1600px+, expansion may occupy layout width. Crossing down below1600px returns to rail mode. Keep collapse state session-local initially; synced sidebar-mode preferences would be separate scope.

### Width budget: protect the compact dashboard

Current Data and Visuals wide layouts require **1120px usable container width**, after page/suite padding. Preserve that threshold.

Using current maximum page gutters80px total, suite inset/border about34px and an illustrative15px scrollbar allowance:

- At1440px with240px in-flow sidebar: `1440 − 240 − 80 − 34 − 15 ≈ 1071px` — below1120px, losing three-row Visuals and wide Data pairs.
- At1440px with72px rail: approximately **1239px** — wide layout retained.
- At1600px with240px sidebar: approximately **1231px** — enough headroom.
- At1280px with72px rail: approximately **1079px** — normal two-column Visuals fallback; do not squeeze values or lower the threshold to hide this tradeoff.

These are design-budget calculations, not runtime measurements. Exact available widths, scrollbar behavior and text zoom must be checked after approval. The1600px default expansion threshold is deliberately conservative.

## Phone: keep the dock, add All pages

Below768px, retain **Dashboard · saved page · Add · saved page · saved page**, current ordering, glass selection, safe-area clearance and contrast behavior. Do not replace a saved item with More or move Settings into the dock.

Add a labelled All pages/menu button at the top-left. It opens a drawer **min(320px, viewport width−48px)** with the same grouped routes and saved quick access. Keep search, notifications, conditional offline access and Settings in the utility header. Below480px the creator button can show the recognizable brand mark rather than forcing the full wordmark between controls; display the full name in the drawer. Maintain44px targets with offline status present and no horizontal header overflow.

An unpinned active page is highlighted in the drawer, not falsely attributed to Settings. Do not automatically replace a dock shortcut with the current route. The drawer is temporary, independently scrollable, and closes on navigation, Close, outside activation, Escape or native Back; the page behind is inert while open.

## Local controls and sticky ownership

**Destinations belong in the rail/drawer. Page views stay on their page. Filters stay near their records.** Allow no more than one sticky contextual region beneath the utility header, using shared header/safe-area offsets. It can wrap inside one surface for large text; do not hide options or shrink type to force one line. Other controls scroll in normal flow.

- **Dashboard:** retain Bank360/My360 and Data/Visuals together as the single sticky glass context capsule, with Scope and Presentation distinguished. They remain Dashboard-local state, not new routes or a global account-scope sidebar menu. Move only Visuals' separate sticky quick-range bar into its normal-flow date/chart control area, adjacent to From/To, selected period, summary and report action. Phone ranges may wrap there; no third floating bar. Cash Flow's Flow/Budget Pace/Saving Pace, card dates/quick ranges, hero Composition/Runway and Monthly Buffer/Coverage, account/activity/exposure filters all stay on their cards. Keep calculations, values and current range persistence.
- **Notifications:** retain Approvals/Alerts/History with counts as the only possible sticky local region. Preferences and Sort stay inline inside Alerts, not as additional navbars. Preserve parsed-suggestion review/deduplication, joint invitations, approvals, history and all decision semantics; opening navigation must not acknowledge items.
- **Ledger:** remove the extra Settings-placement row. Keep search, All/Income/Expense/Transfer and active contact/profile/category query context together in normal flow, with existing clear behavior and deep links. Current visible source has these controls; do not invent date/vault selectors from old route inventory text. Distinguish local search from global search.
- **Accounts/Calendar/Reports:** keep Add Account, account diagnostics/detail links, month arrows/day/EMI controls/Add Recurring, report dates/filters/export/corrections near their own content. No card control moves into the sidebar; no financial content redesign.
- **Settings:** keep actual settings search, profile, appearance/icon, security/lock, integrations, optional features/guided tips, native/PWA updates and sign-out/dangerous actions. Preserve its grouped module launcher initially as a compatibility surface, with copy pointing to All pages rather than saying modules belong to Settings. Remove automatic Back-to-Settings/Move chrome from ordinary pages; retain pin/reorder capability deliberately in Customize Navigation, reached via the existing editor.

Compact Bank360 Data is approved; Bank360 Visuals review is pending. Navigation discussion does not approve Visuals, My360 or later QA stages. Preserve the current compact cards, motion and all features.

## Preferences and migration: preserve the existing contract

Keep profile `navbar_layout`, ordered `mobileSelectedUrls` (max3), `desktopSelectedUrls` (max10), owner-scoped cache, `_sync` timestamp/writer metadata and existing legacy normalization. **Core option needs no new persisted schema or default rewrite:** desktop choices become Quick access; mobile choices remain dock choices.

Separate saved pins, rendered shortcuts and all enabled pages. Do not persist an old horizontal-capacity slice as the new preferences. Decouple active route/grouping from old `getPlacement`/Settings attribution. Preserve Dashboard/Settings anchors and optional gating; a disabled saved module should return to its saved position when re-enabled.

Retain profile read-failure retry, late-response/local-edit protection, cross-tab/device sync and owner separation. Valid empty arrays are intentional. Only absent/malformed preferences fall back to existing defaults; failed remote reads do not authorize writing defaults. Loading/resizing the shell must not mutate selections. Relabel editor sections to Desktop quick access / Mobile dock and preserve move buttons, limits and `/settings?section=navbar` compatibility. Keep appearance/security/updates section/tab aliases and global search shortcuts/history.

New dock capacity, synced expanded-sidebar state or user-customized group order would require separate approval/versioned migration.

## Accessibility, Back and performance

Use ordinary route links with `aria-current`, semantic navigation landmarks, visible focus and labelled controls. Drawer focus is trapped/restored; background is inert; page scroll is restored on close. Preserve screen-reader order and200% zoom, safe areas, reduced motion and privacy. No private financial/secret-vault labels in unauthenticated chrome.

Native MainActivity currently sends Back to WebView history. Existing `useModalBack` and Layout's `rrModalOpen` handle dialog/form history. Coordinate drawer lifecycle with those owners: Back closes the topmost overlay first, dirty forms retain cancellation, and route selection must not race an asynchronous history cleanup or leave stale entries. Do not blindly add a competing popstate listener. Collapse alone adds no route history; preserve browser Back/Forward, direct-entry details, auth/share-file intake and transaction drafts. Native Java changes should not be needed for a web navigation drawer.

Retain route lazy imports, intent prefetch, isolated hero/AnimatedNumber counters,200px chart mount margin, stable chart instances and approved animation durations. Opening a rail overlay must not remount routes/charts or start all modules' data requests. Preserve the single insights owner and contrast cache/throttling. Prefer CSS width rules and a token-backed sidebar surface; add no new blur stack, per-row glass canvas, continuously measured scroll layout, animation dependency or broad native rewrite.

## Reversible scope and approval checks

After explicit approval, likely changes are Layout; a small shared registry-derived navigation component/helper; workspaceLayout/context display consumers; SettingsPageShell; Settings editor/launcher copy; Dashboard sticky/range arrangement; scoped index/dashboard CSS. CommandPalette shortcut copy may change while keeping search logic. Adjust Notifications/Ledger/Reports only if their named local-control cleanup is approved. Keep route paths, financial helpers, backend, schema, optional flags and native features intact. Update relevant navigation/preference/history/motion tests without weakening behavior/performance assertions.

Before implementation, create a separately named, byte-verified **current pre-navigation** source/build checkpoint. `dashboard_before_compact_20261024` predates approved compact Data and is not a current navigation restore point. Never overwrite it or restore the entire dirty worktree. Record actual edited files so rejection can restore navigation scope without undoing approved compact/performance work or financial data.

After implementation approval, validate:

1. All16 ordinary routes, Notifications, both detail templates, auth guards, optional gating, pinned/unpinned active state, settings aliases, search/deep links and Back/Forward.
2. Unchanged saved order/cache/profile on load/resize, including empty/10/3 selections, legacy input, delayed/failed reads, offline edits, cross-tab/device and account switching.
3.1440×900 rail and overlay;1600px+ expanded/collapsed;768/1024/1280 thresholds;393×852 and360px phones,200% zoom and offline badge pressure. Measure actual1120px containers; verify no horizontal overflow or lost shortcut.
4. Single local sticky region, card-local filters, list-only scroll chaining, focus/inertness, global search/recent history, Add/dirty-form flows and unread/approval behavior.
5. Real Android WebView/hardware Back after Redmi reconnects. Desktop inspection is not native proof. Retain performance budgets and no financial/preferences writes merely from navigation; build/install only through the separately approved QA workflow.

## Final decisions for the user

Approve or revise these before any implementation:

1. Option B, rather than minimal topbar cleanup A or drawer-first C.
2.72px rail below1600px;240px overlay there;240px in-flow on larger screens, preserving1120px chart threshold.
3. The visible groups and saved-order Quick access, with unchanged URL/preference contract.
4. Phone dock unchanged; All pages drawer added; Settings gear retained; compact brand when necessary.
5. Remove repeated Settings-placement chrome while keeping the editor and Settings launcher compatibility.
6. One Dashboard scope/presentation sticky surface; Visuals quick dates in normal flow; card filters unchanged. Explicitly name any Notifications/Ledger/Reports cleanup included in approval.

No prototype/canvas or implementation is part of this consultation. Present this recommendation for discussion, then wait for the user's FINAL approval.
