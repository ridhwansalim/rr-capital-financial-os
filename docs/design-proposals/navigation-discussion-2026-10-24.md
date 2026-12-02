# Navigation discussion proposal — 2026-10-24

Status: discussion only, user final approval required. No live application changes. Existing REA task was given the full source-grounded current setup in navigation-sidebar-rea-brief-2026-10-24.md. REA confirmed the layered-navigation problem and recommended a 72px desktop rail with overlay expansion, full240px sidebar only at>=1600px, phone drawer plus existing saved-pin dock, and a single sticky page-context region. Its detailed review is still running when this discussion draft is written; the route grouping below is the parent agent's proposed concrete arrangement.

## Recommended hybrid shell
- Desktop768–1599px:72px left rail; expand to240px labeled overlay on explicit click, with no content-width jump. Label tooltips and keyboard names on collapsed icons. Show Dashboard, saved desktop pins in their saved order, all-pages access and Settings. Full grouped menu opens in overlay, with scrollable destination body if needed.
- Desktop>=1600px:240px labeled grouped sidebar in the layout, user can collapse to72px. Keep the current1120px usable dashboard/grid breakpoint; never squeeze charts to fake fit. At1440px, a240px in-flow sidebar leaves roughly1071px for Visuals;72px rail preserves roughly1239px, allowing the new three-row layout.
- Replace the global horizontal destination pill with a small utility header containing current page title/context, search, notifications and conditional sync status. Branding/creator access at sidebar top. Maintain existing FAB actions rather than duplicating a second Add menu in sidebar.
- Phone<768px:Menu button opens the same grouped drawer. Retain Dashboard+3 existing saved quick links and central Add in the bottom dock, plus existing search/bell/Settings access in top header. Drawer dismisses on destination selection, outside tap, Escape and Android Back before navigating away. Honor safe areas and modal focus/scroll locking.

## Proposed visible groups (all destinations retained)
- Daily: Dashboard, Ledger, Calendar.
- Money: Accounts, Savings vaults, Contacts.
- Commitments: Chittis, Debts & IOUs.
- Planning: Reports, Budgets, Savings goals, Financial wellness.
- Tools: Calculators, Shopping lists.
- Utility/footer: Notifications & approvals, Offline queue/status, Settings. Keep bell as main notifications entry; no unnecessary duplicate persistent utility buttons in rail. Account details and Customer360 remain contextual deep links with parent destination active.
Optional modules appear only when enabled. Visible menu labels may shorten existing canonical Settings labels without silently changing their underlying group contracts.

## Local controls and sticky ownership
Global sidebar means destinations only. Page views stay on page; filters stay near their content.
- Dashboard:Bank360/My360 and Data/Visuals remain one contextual row. It is the only sticky page control region. Quick date ranges/date fields remain with Cash Flow or Visual intelligence in normal flow, removing the second sticky date bar. Composition/Runway, commitment modes, account/activity/exposure filters remain inside their cards, visually secondary and not floated.
- Notifications:Approvals/Alerts/History is the page-view row; sort, preferences and history filters remain with their selected content. No new sidebar entries for these tabs.
- Ledger:one search/type/date/filter toolbar, wrapping cleanly; do not turn transaction types into global navigation.
- Settings:settings content and its existing security/appearance/native tools remain. Financial modules move to grouped all-pages navigation; remove the redundant Settings launcher from the primary Settings page and obsolete Back-to-Settings/Move-to-Navbar row on module pages. Replace placement editing with navigation shortcut editing in Settings; retain current section deep links and compatibility with existing events.
Use existing RR Capital palette, type, light/dark surfaces and restrained glass on shell/active controls. Avoid applying heavy glass shadows to every filter. No financial feature or card removals.

## Preferences and rollout
Retain profiles.navbar_layout mobileSelectedUrls(max3) and desktopSelectedUrls(max10), saved order, owner-specific offline cache, sync versioning and optional flags. Treat existing arrays as favorites/quick links, not route availability. Unpinned enabled modules remain in grouped menu. Do not reset account preferences or mutate data for this change. Any additional drawer/collapse preference needs an explicit compatible default, not overwriting the existing schema.

Before implementation preserve a NEW exact current-shell checkpoint including Layout, Settings, SettingsPageShell, workspace/registry, theme/motion CSS, Dashboard and Visuals plus package/config/public/build files and APK. Existing dashboard_before_compact_20261024 predates the compact redesign and is not the new shell restore point. Never reset the dirty worktree wholesale.

After explicit approval: staged web implementation and desktop/mobile review first. Validate all route reachability/deep links, saved-pin synchronization, Settings anchors, optional modules, keyboard/focus, drawer Back/dismissal, overlays/z-index, privacy, scrolling, no overflow and motion/performance. Build/sync/install and inspect Android after web review and device availability. Keep existing compact dashboard geometry tests and performance isolation. User may approve shell only or request changes; consultation is not permission to edit the live UI.

## REA final review supersedes initial discussion details
The completed navigation-sidebar-rea-proposal-2026-10-24.md is now available. Use its complete reviewed grouping: Daily work (Dashboard, Ledger, Accounts, Calendar), Commitments (Chittis, Debts), Planning & insights (Reports, Budgets, Savings goals, Financial wellness), Resources & tools (Savings vaults, Contacts, Calculators, Shopping lists), Utilities (Offline queue, Settings) with Notifications reachable by bell and utility link. Retain the existing Settings launcher as a compatibility section initially; do not delete it in the core shell pass. The source Ledger currently exposes search/type/query-linked filters, not a new date/vault filter UI. Avoid duplicating the page title in utility header and PageHeader. Remaining architecture, width, approval and preservation boundaries stand. No implementation approved yet.
