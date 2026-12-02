# Hybrid navigation implementation — 24 October 2026

User explicitly approved the hybrid recommended after REA consultation: desktop rail/sidebar, phone drawer plus existing bottom dock. All work is scoped to navigation and local sticky ownership; the wider synchronized UI tour is still in progress.

## Result
- Desktop768–1599px uses72px rail with Dashboard and saved desktop shortcuts, All pages and Settings; grouped240px overlay leaves chart width unchanged. At1600px+, full240px sidebar can collapse to72px. Sidebar destinations alone scroll; current route indication uses links and a visible active marker. Icon labels appear on hover/focus.
- Utility header retains search, notifications and conditional sync status. Creator access stays at sidebar brand. Desktop Add and all three existing forms stay. Phones retain the original saved3 shortcuts+Dashboard+central Add dock and Settings gear; All pages adds a grouped drawer. Mobile drawer uses mobile saved-order shortcuts, desktop drawer uses desktop saved order.
- Groups reference canonical registry metadata: Daily work; Commitments; Planning & insights; Resources & tools; Utilities. Enabled ordinary destinations and Notifications remain reachable; details resolve their Accounts/Contacts parent. Optional flags still apply without deleting saved pins.
- Drawer traps focus, restores it, makes background roots AND portal siblings inert, locks scrolling without width jump, and closes on outside/Close/Escape/browser Back. Link selection pops its temporary entry before navigation so Back does not reopen a stale drawer. Ctrl/Cmd+K closes the drawer before opening global search.
- Dashboard keeps one sticky Bank/My and Data/Visual selector. Visuals quick dates are normal-flow controls. Financial cards/layout/calculations and chart performance boundaries remain unchanged. Repeated Settings-placement breadcrumb/Move rows are retired; Settings launcher remains for compatibility. Editor labels now describe navigation shortcuts; navbar/navigational deep-link aliases and old search term remain supported.
- Profile navbar_layout shape, ordered arrays,10/3 limits, sync metadata, owner cache, late-read protections and feature flags are preserved. Desktop shortcuts no longer disappear from horizontal capacity slicing. No financial/database writes or dependency changes.

## Evidence
- Production npm run build and E2E TypeScript pass.
-18 unique targeted Playwright tests pass across final runs: quick add, recent history, keyboard Spotlight/settings aliases, all saved rail shortcuts through768/900/1440/1600 widths, preference editing/reload hydration, narrow editor, seven motion/performance checks, three compact-layout checks, and two hybrid drawer/layout checks. The final drawer check was rerun after background-portal inertness and passed. Chart comparison count during count-up remains0; scroll color canvas reads remain10.
- A prior no-scroll assertion in Split a Bill failed equally on the saved pre-navigation UI (411px content in354px form at320x568), proven through isolated baseline source. Test now enforces the actual required contract: vertical scrolling allowed when necessary, no horizontal overflow, within-screen bounds and reachable submit. No SplitExpenseModal production edits.
- Source API and real account Responsively previews checked at1440x900 and394x852.8charts/8canvases mount in both; no horizontal overflow. Desktop chart grid1239.4px retains the1120px wide threshold. Range selector position is static. Native physical verification remains pending.
- Responsively previously used Focus/individual layout, leaving a preview offscreen and pausing RAF/intersection callbacks. Restarted its existing app, selected Grid and50% preview zoom to make both actual frames visible. Preview dimensions themselves remain1440x900 and393x852. Old static SW caches were refreshed locally without deleting authentication, IndexedDB or financial data. Orca desktop connection was unavailable; programmatic Electron/CDP and Responsively tools completed web inspection.

## Preservation and rollback
NEW restore point: design-backups/navigation_before_hybrid_20261024.383 byte-verified files including pre-navigation source/public/dist/config, E2E tests and APK. All hashes verified again after web build. No .env.local/private keys or DB snapshot. Existing dashboard_before_compact_20261024 and older backups untouched.

Changed existing source: components/Layout.tsx, SettingsPageShell.tsx, CommandPalette.tsx, LiquidSearch.tsx; lib/workspaceLayout.ts; screens/Dashboard.tsx, Settings.tsx. Added: components/WorkspaceNavigation.tsx, lib/workspaceNavigation.ts, styles/workspace-navigation.css. Tests: e2e/readiness.spec.ts. Build regenerates public/version/OTA manifests, dist and Android bundled assets/APK. Machine-readable source list: .qa-checkpoints/hybrid-change-manifest.json.

To roll back after user request, restore only those navigation files from this checkpoint after checking later edits; remove only the new navigation imports/components/styles in that scoped rollback. Never reset the dirty worktree, replace the compact dashboard from an older backup, or roll back financial data/profile preferences.

Android sync/build status is recorded in the completion note after packaging. User visual approval of the IMPLEMENTED navigation is still pending; architecture approval does not approve every later tour stage. Bank360 Data was approved before this change; Bank360 Visuals and My360 still need their own full reviews.

## Packaging completion
Final production build, E2E TypeScript, npx cap sync android and gradlew assembleDebug succeeded. Final snapshot verification:383 files intact, no damaged entries. ADB still lists no devices: APK is built at android/app/build/outputs/apk/debug/app-debug.apk but NOT installed or on-device verified. Awaiting user inspection of implemented navigation before continuing the tour.
