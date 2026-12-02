# Platform dropdown unification - 2026-10-31

User approved the calendar menus and requested the same dropdown model throughout the project, specifically transaction From/To accounts, repeat templates and People. The prior version is preserved under design-backups/before_platform_dropdowns_20261031/manifest.json (205 hash-verified original source/test files; three new-file paths and changed-original paths recorded). Main src/index.css is byte-identical to that checkpoint. No new dependency, schema, auth setting, financial record, or public deployment.

## Implementation

- AppSelect replaces all 34 existing user-facing native selector definitions across 18 source files, including legacy screens. Real select elements retain original IDs, labels, refs, name/value/defaultValue, required/disabled behavior, optgroups and callbacks. Their rendering is enhanced with a themed rounded display and a matching scrollable menu. AST comparison verifies every original selector's complete props/options/handler definition is unchanged after normalizing only the component tag. Native elements remain internal proxies in AppSelect and the already-approved calendar component; no old user-facing native popup site remains.
- DropdownPanel paints in the browser top layer while retaining DOM membership in the form's focus trap. It measures the anchor, flips above when needed, clamps to the visible viewport and modal padding, and stays above the mobile dock. Selected/disabled choices, wheel/touch scroll, typeahead, keyboard navigation, outside/blur/Escape/Tab dismissal, and single input/change dispatch are preserved or supplied centrally. Escape closes the menu before the parent modal. Choosing a menu row does not trigger ancestor card clicks or submit a form. No extra network reads.
- dropdowns.css uses the approved calendar surface, border, shadow, 12px panel/8px rows, primary selected cap and hidden scrollbars, with existing theme variables. Native form field text size/weight and layout classes are retained; full-width fields and compact filters retain their intended placement.
- Twelve custom menu/result-panel sites share rr-menu-surface: debt/EMI/split people lists, transaction reference tags, add/edit co-owner searches, contact mapping results, notification priority sorting, global search and retained legacy search source. Existing search, multi-tag, grouping and action handlers are unchanged. The global search bar remains glass; its result menu now uses this approved opaque themed model. Removed obsolete canvas/background contrast sampling for that result panel because its color no longer depends on underlying cards. Categories, one-letter updates, last-three matching searches and account sync remain.
- Calendar month/year presentation stays approved and is not converted into a different form control. Navigation pills, inline accordions, cards and main theme tokens are unchanged.

## Selector inventory

- src/components/AddAccountModal.tsx: 3 selectors.
- src/components/AddDebtModal.tsx: 1 selectors.
- src/components/EditAccountModal.tsx: 2 selectors.
- src/components/PendingRequests.tsx: 1 selectors.
- src/components/SettleDebtModal.tsx: 1 selectors.
- src/components/SplitExpenseModal.tsx: 2 selectors.
- src/components/TransactionModal.tsx: 4 selectors.
- src/components/vaults/VaultEditor.tsx: 2 selectors.
- src/screens/Accounts.tsx: 1 selectors.
- src/screens/Activity.tsx: 1 selectors.
- src/screens/Budgets.tsx: 1 selectors.
- src/screens/Calendar.tsx: 4 selectors.
- src/screens/Chittis.tsx: 3 selectors.
- src/screens/Debts.tsx: 1 selectors.
- src/screens/Reports.tsx: 1 selectors.
- src/screens/Settings.tsx: 3 selectors.
- src/screens/Transactions.tsx: 2 selectors.
- src/screens/VaultDetail.tsx: 1 selectors.

## Verification

64/64 broader browser checks passed on an immutable build. After final font/width/dock placement refinements, all 19 selected targeted cases have passing evidence: 18 passed in the main run; one browser-context setup timed out before executing its test and passed unchanged in isolation (5.6s execution). Do not claim a clean final 19/19 batch. Tests cover 1366/390/320 light/dark forms, touch, long list scrolling with no scrollbar, exactly one input/change event, required validation, groups, account/vault endpoints, template application, people/reference persistence, inline Create Account/Back drafts, shared-credit writes, settlements, transfer retry/offline behavior, filters/settings pages, search and calendar regressions. Synthetic isolated accounts only; no hosted financial writes. Early failures were corrected stale search-role/Accounts-heading expectations, a test inspecting collapsed Advanced fields after Back, old adaptive-search style expectations superseded by the new menu model, and viewport-resize observation races; unchanged overflow/bottom limits are now polled briefly for actual browser layout settlement. No permission/security workaround.

App/E2E TypeScript, npm run build, npx cap sync android and Gradle assembleDebug passed. Existing large-chunk/deprecation/flatDir warnings remain. All 161 embedded web files byte-match dist. Package receipt .qa-checkpoints/platform-dropdown-build-20261031.json. Redmi disconnected: not installed or physically verified. APK is debug build for the ongoing QA session. Local Vite remains on localhost:5173; no public deployment.

Tour remains at Stage7. Income base review received good with this global follow-up; new dropdown presentation awaits user inspection before advancing. Source rollback must be selective using the checkpoint, preserving unrelated work and existing records. No database rollback is needed for this UI change.

APK receipt:
{
  "apk": "android\\app\\build\\outputs\\apk\\debug\\app-debug.apk",
  "bytes": 15400455,
  "sha256": "5eb457cdb0ad3285ac65cabc35789af75d6e10ac1518aa3ab8e1b32137fbea64",
  "embeddedFilesMatched": 161,
  "webBuild": "passed",
  "capSync": "passed",
  "gradle": "passed",
  "installation": "pending: Redmi disconnected",
  "broaderRegressionChecks": 64,
  "nativeSelectorDefinitionsPreserved": 34,
  "customMenuSites": 12,
  "finalTargetedChecks": {
    "selected": 19,
    "mainBatchPassed": 18,
    "contextSetupTimeouts": 1,
    "unchangedIsolatedRerunPassed": 1
  }
}
