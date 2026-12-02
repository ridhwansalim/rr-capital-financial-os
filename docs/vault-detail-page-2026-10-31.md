# Individual savings vault pages - 2026-10-31

User approved the shared Transaction Transfer flow, then requested removing the overview activity panel and opening each vault on a dedicated page like bank account details. This feature awaits Stage 6 visual approval; later tour stages remain pending.

## Navigation and layout

New protected utility route /vaults/:id uses the shared route registry. Savings Vaults cards and the vault cards inside Accounts are keyboard-accessible links with a card-wide click target; Edit, eye and transfer buttons stay independent. LiquidSearch vault results open the specific vault and no longer display its masked balance. Sidebar active navigation remains Savings vaults, while the page toolbar uses Vault details metadata. Dynamic bank/customer routes also receive their own existing titles through segment-based registry lookup. No extra destination was added to navigation menus.

The overview activity panel is removed. Its approved create/edit fields are extracted into VaultEditor and retained on the overview, arranged beside the vault list on desktop and above it on mobile. The detail page follows AccountDetail surfaces, header/back link, four metrics, progress panel and history/sidebar structure, using current theme tokens.

Details include saved balance, target, amounts added/released this month, remaining target and progress, total additions/releases, creation/update dates, liquidity treatment, icon/color, full movement history and linked account pages. History supports activity/account search, movement direction, From/To dates, clear filters and pages of 25. Only the history list scrolls internally with overscroll auto; card headers and other content scroll the main page.

## Data and privacy

History fetches every movement in stable 500-row request pages, including permitted related account names. AbortSignal and owner-scoped page snapshots prevent stale route responses from replacing current data. History totals use the complete fetched history, not the former 20-row slice. Backend errors produce Retry without fabricated zero totals. Missing/unavailable/other-owner vault IDs never mount the detail content or load its history.

The existing VaultBalanceVisibilityProvider and configured biometric/PIN fallback protect the detail view. Saved balance, target, remaining, totals and history amounts stay masked together; progress width/percentage stay hidden until reveal. Owner/view grants remain outside caches and reset across vault/navigation boundaries. Account names and movement dates remain readable. No schema, accounting, biometric settings or PIN verifier changes.

Add money/Withdraw open the already approved Transaction Transfer modal with the vault endpoint prefilled. Existing online/today/generated-description reservation RPC and bank/net-worth calculations are unchanged. Edit uses the shared viewport-contained modal with a fixed form footer. Empty vaults can be deleted only when no movements exist; server guards remain authoritative. The editor verifies the current session owner before writing and uses a synchronous duplicate-submit guard.

## Evidence and preservation

Twenty focused browser cases passed across final runs: nine detail-page cases (six light/dark desktop/390/320 layouts, full 505-row history totals/filtering/paging/account links, Accounts/search navigation and metadata edit, error/foreign-owner handling), one synthetic create/inline-edit-cancel/empty-delete case, and ten regression cases (detail PIN reveal/remask boundaries, eight shared vault-transfer cases, prior reveal/hide boundary case). Final types for app/E2E and six route registry checks passed. Screenshots .qa-checkpoints/vault-detail-{light,dark}-{1366,390,320}.png. All financial and credential activity in tests used synthetic backend records, not the signed-in real account.

Nine original files are hash-verified at design-backups/vault_before_detail_page_20261031/manifest.json. Three new files are recorded there for selective rollback. Do not broadly restore the dirty workspace. Main theme variables remain unchanged.

Web build passed with existing chunk-size/deprecation warnings. Android packaging receipt follows after verification. Physical Redmi inspection and visual user approval remain pending.

Capacitor sync and Gradle debug build passed (existing flatDir/SDK XML warnings). APK 15393121 bytes; SHA-256 dfb11cb124b714bf5a3116759a4a1c6151c6223b1defd8c782c029985fc221be; all 156 embedded web files byte-match dist. Receipt .qa-checkpoints/vault-detail-build-20261031.json. Redmi disconnected, so not installed or physically verified. Localhost5173 HTTP200.
