# EMI default accounts and optional help — 2026-11-04

The user asked why Proxy They pay implies the same repayment account will be used for the entire tenure, and requested removal of long explanations from the EMI form. Those explanations should be available behind an info icon instead.

## Changed

- Calendar labels the setup account Default payment account. Payment modals preselect the schedule owner's available setup account, but each installment can use another account. An override applies to that payment and does not replace the stored default. Counterparties are not prefilled with the creator's account. Missing/deleted defaults fall back to explicit selection.
- Existing backend payment routes already accept the actual selected owned account per payment. No debt, settlement, installment or balance RPC changes were needed. A proxy setup fee still uses the selected setup account when accepted; this is explained in the info panel.
- Removed New EMI Schedule's subtitle, plan explanation paragraph and linked-loan explanation paragraph. A single InfoHint next to Name / Item offers plan-specific guidance, account flexibility and applicable fee/loan notes.
- InfoHint uses the existing Radix Popover dependency and existing theme tokens. Mouse hover, touch tap and keyboard activation work; Escape closes the hint without closing the form. Hover content remains available when the pointer moves into it. It respects reduced motion and viewport collision bounds.
- Payment dirty tracking compares the current account against the initial suggested account so opening and closing an untouched payment does not trigger a discard prompt.
- Checkpoint: `design-backups/before_emi_account_info_20261104/`.

## Evidence

Four isolated built-preview browser cases passed at 1440/390: hidden help, hover/tap, Escape, hint bounds, personal linked-loan creation, both proxy directions, private contacts/retry reuse, and sending the actual alternative account to each payment RPC. The default is suggested again for the next payment. App and E2E TypeScript passed; a transient syntax error during editing was corrected before the successful production build. No live financial records were written by tests. Mobile screenshot inspected: shorter form, unchanged theme and liquid selector, visible footer, no horizontal overflow. No new dependencies, fonts or imagery.

Production build, Capacitor sync and Gradle assembleDebug passed. Gradle's first sandboxed attempt was denied access to its external cache lock; the authorized elevated retry succeeded. Native build `20261103`, web/OTA `2026.11.4035602126`. APK SHA-256 `7843991e5db13fd69ec394843e0b953c0f13042b1179cf2d90e8458d66733c49`, 13,218,643 bytes; 176 bundled assets byte-match the synced build. Signing certificate remains `29861ea2dd5c7cb073339e410d8877af38694c25914d1f1f5163f58ca60c4725`.

Published READY `dpl_7AYaf7QF1QjCUnmxhvQHtt22f4wb` at https://financial-os-orcin-ten.vercel.app; immutable https://financial-dfy2woi1o-ridhwansalims-projects.vercel.app. Native download https://financial-os-orcin-ten.vercel.app/android/RR-Capital.apk. Live manifests agree and downloaded APK hash matches. Public desktop/mobile sign-in passed with zero overflow, page errors or writes. Downloaded OTA archive checksum verified `a8c44d328c25099fbb8fbb9bfc9288c9f5fb66c92542cb778aa39ddb83019e44`; production backend verified and test origin absent. Local OTA metadata aligned with publication. Receipt `.qa-checkpoints/emi-account-info-live-receipt-20261104.json`.

Redmi remains disconnected. Installer is published but not installed or physically tested. Full QA goal remains active, awaiting this screen's user review. No financial data reset, schema migration or debt changes.
