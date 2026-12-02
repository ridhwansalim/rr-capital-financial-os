# Debt account picker refinement

Track P2P Debt now shows account name and balance on separate lines in both the closed field and open choices. Selected options show a checkmark; long names wrap in menu rows. Uses shared INR formatting, existing theme tokens and the approved calendar menu surface. Native select values, required validation, events and keyboard behavior remain intact. Other menus retain their existing labels.

Preserved three original source files with hashes in design-backups/before_debt_account_picker_20261031/manifest.json. Six focused picker checks and six transaction selector regressions passed across light/dark themes at 1366, 390 and 320px. Browser screenshots inspected. npm run build, cap sync android and Gradle assembleDebug passed. All 164 embedded public web files byte-match dist. Redmi absent from adb devices; installation and physical verification pending. No financial writes or public deployment.

The apparent corrupted rupee symbol in PowerShell was an output decoding artifact; original source already contained the correct character.

Same component awaits user reinspection.

## Closed-field correction after screenshot feedback

The user screenshot exposed wallet/text overlap in the empty closed selector. Replaced the loose icon with a dedicated 32px badge and enforced 56px text padding on this account field. Six light/dark cases at 1366, 390 and 320px now explicitly assert at least 10px icon/text spacing and 6px chevron spacing, before and after selection. All passed. Empty and selected field screenshots captured and inspected. This corrects the missed closed-control layout; the menu design and original field handlers remain intact.

## Current state: universal dropdown restored

User rejected the special account-picker style and explicitly requested the universal dropdown. Removed the custom two-line display, balance subrows, checkmark, wallet badge and all corresponding CSS/option metadata. AppSelect.tsx is byte-identical to its approved pre-refinement backup. Debt field uses the standard AppSelect with normal horizontal padding and no external icon; account labels retain name and INR balance. Added label association. Six updated universal-style checks plus six existing transaction selector regressions passed across light/dark and 1366/390/320px. This supersedes both designs above; same component awaits reinspection.

## Person search and account fields matched to Transaction

User clarified that both Who borrowed/lent person search and Paid from/Deposited to must match New Transaction account selectors. Person search now uses the shared top-layer DropdownPanel with rr-dropdown-option rows, matching surface, corners, hidden scrollbar, viewport/dock positioning, outside/Escape dismissal. Removed old inline person lists and decorative icons. Existing owner-scoped contacts/search and local contact selection preserved; selecting a new name remains draft-only until form submission. Account selector now uses identical Transaction endpoint classes and is directly under its label, without the older wrapper/margin. Person input has standard padding and a right chevron or clear action. Restore snapshot: design-backups/before_p2p_universal_fields_20261031/manifest.json. Same component remains under review.

Final P2P fields validation: 18/18 browser checks passed. npm run build, cap sync android and Gradle assembleDebug passed. All 163 APK embedded web assets match dist byte-for-byte. Redmi disconnected, installation pending. Localhost HEAD200.

## Screenshot-driven layout and option parity

User compared Transaction and P2P screenshots and rejected full-width P2P account menu plus highlighted disabled placeholder and missing Accounts heading. P2P now makes person search a full row and puts description/account side by side at desktop, stacking on mobile. Uses Choose an account and Accounts optgroup just like Transaction endpoints. Shared menu leaves empty placeholder visually neutral instead of highlighting it as a real account. Popup may flip above where viewport space requires. Same component pending approval.
