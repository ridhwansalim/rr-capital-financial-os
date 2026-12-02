# Compact financial modal suite - 2026-10-26

The user requested the approved Add Account layout across other applicable modals, specifically including New Transaction, Track P2P Debt and Split a Bill.

## Shared pattern

`src/components/ui/FinancialModal.tsx` and its stylesheet provide the common shell. It uses the Account form's existing theme variables, 820px desktop width, 24px corners, frosted surface, compact heading, circular close button and consistent controls. Global theme tokens and the approved Add/Edit Account and Creator designs were not edited.

The portal renders above the desktop utility header. The overlay centers the dialog in the available visual viewport, responds to keyboard/viewport resizing and reserves space above the mobile bottom dock. Only `.fm-body` scrolls vertically when necessary; the header and `.fm-footer` remain visible. The form and modal never scroll horizontally. Shorter desktop forms use the extra width rather than forcing a narrow vertical layout.

Primary fields use a responsive two-column desktop grid. Amount/date stay paired on normal phones and stack at widths below 350px for legibility. Transaction extras remain in Advanced options. Contact results flow inside the body rather than being clipped beyond a scroll container. The same liquid selectors retain equal segment/cap geometry. Payment history uses two columns on desktop and one on mobile.

The shell contains keyboard focus, restores the prior focus on close, handles Escape through each form's existing close guard and supports nested receipt setup prompts without closing the parent draft. Existing data loading, ledger/settlement RPCs, validation, request identifiers, offline queue behavior and discard confirmations remain in the consumers.

## Updated dialogs

- New Transaction and its inline account form.
- Receipt API-key setup prompt nested in Transaction.
- Track P2P Debt.
- Split a Bill, including Equal, Exact and Percent modes.
- Settlement / Send Payment.
- Installment Payment History.
- Create/Edit Chitti Plan, Claim Pot and Pay Installment.
- New EMI Schedule (personal and both proxy modes) and installment payment.
- Reports entry correction.
- Settings navigation shortcut customization.

## Preservation

`design-backups/modals_before_compact_suite_20261026/manifest.json` contains eleven original source/test/checklist files with verified SHA-256 hashes. Restore only explicit files or matching hunks, then remove the two new shared-shell files when reverting their consumers. Do not broadly reset this dirty workspace. This preserves the approved Vault reveal and Accounts changes.

## Validation and review

Validation results and current APK/device status are appended below after final checks. Automated UI checks use synthetic records and a blocked external backend, including explicit assertions against unintended writes. No user financial records were created or changed.

This is a user-requested batch polish pass. It does not approve or skip any tour stage. Savings Vaults still awaits user reinspection; the new dialogs await visual approval.

Final browser checks: **19 selected tests passed**, comprising 12 new responsive modal cases and 7 related regression cases. The responsive cases cover light/dark quick entries at 1366x768, 390x844 and 320x568; all split modes; current-owner contact selection; nested receipt prompts; draft preservation; focus wrapping; reduced viewport height; schedules, history, correction and navigation dialogs; and settlements. The related cases verify quick-add access, narrow navigation selectors, recurring-plan containment, account deduction drafts, helper contrast, rejection before an account opening date, and unchanged India-time ledger payloads. App and E2E TypeScript checks passed. Some older assertions were updated to target the approved Account form, scope selects to their dialog, and await asynchronous close.

`npm run build` and `npx cap sync android` passed. Live Responsively previews at 1440x900 and 394x852 show New Transaction with zero content scrolling in its default state, no horizontal overflow and a visible/clickable action. Automated interaction tests did not use real financial records. Android build and connection status follow below.

Android `assembleDebug` passed. APK: 15,381,584 bytes; 93 embedded asset/index/service-worker files byte-match current dist. No connected device was listed by ADB at packaging, so installation and actual Android touch/keyboard review remain pending.
