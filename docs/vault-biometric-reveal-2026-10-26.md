# Reveal all vault balances with device verification — 2026-10-26

The user requested biometric reveal and explicitly selected **Reveal all vaults together**. The old browser path chose the app PIN before registered device authentication, and every vault had an independent reveal state.

## Result

- A single `VaultBalanceVisibilityProvider` now owns the balance-visibility grant for each vault view. Savings Vaults and the Accounts vault section each have a **Reveal balances / Hide balances** control. An eye icon in either group uses the same verification and shared visibility state.
- One successful verification reveals all balances for that authenticated owner in the current view. Individual cards no longer need separate verification. A synchronous busy guard prevents overlapping verification requests.
- Android tries the installed biometric plugin when fingerprint/face hardware is available and enrolled. This explicit vault action does not require enabling automatic biometric app locking. The existing OS device-credential fallback remains available. The app's biometric-lock preferences are not automatically enabled or changed.
- Browser/PWA uses the authenticated owner's registered WebAuthn credentials before considering an app PIN. Credential IDs come from that owner's profile, and the existing origin/challenge/RP/user-verification checks remain. Standard and URL-safe credential IDs are normalized for comparison. A browser needs a trusted device registered in Security settings; the PIN fallback explains setup and links there.
- When no app PIN or biometric setup is configured, tapping Reveal balances shows all balances directly after checking the signed-in owner and security configuration, as explicitly requested by the user. With a configured lock, verification failure, cancellation, unavailable setup, identity mismatch, stale responses, or background results do not reveal balances. A failed settings read is not treated as no setup. Native phone hardware enrollment alone does not force an app-level lock.
- Grants are bound to the owner and router view key, kept only in React state, and never written to page-data cache, local storage, IndexedDB, profile data, or another device. Grants close on hide, navigation, backgrounding, workspace lock, sign-out/identity change, unmount, or 30 seconds of inactivity. Normal activity resets the existing inactivity timer.
- PIN fallback is a single portal dialog, with a masked numeric input, focus containment/restoration, Escape/Cancel, and a vertically constrained layout above the mobile bottom dock. It is no longer duplicated inside each currency span.
- Native biometric activity is coordinated with AutoLockProvider so a successful vault/settings device check does not immediately cause a second workspace prompt. Failed checks retain normal resume-locking policy. Workspace locking also revokes vault visibility.

## Scope and preservation

No financial records, balances, movement RPCs, schema, or global theme tokens changed. Vault create/edit/contribution/withdrawal forms remain unchanged. The approved Accounts cards and shared-credit summaries remain intact; its vault section gains the same reveal-all control.

`design-backups/vault_reveal_before_biometrics_20261025/manifest.json` preserves seven original files with verified SHA-256 hashes: MaskedVaultBalance, biometrics, AutoLockProvider, SavingsVaults, Accounts, readiness tests, and the QA checklist. This is the exact state before the biometric work, including the approved Accounts polish and loading fix. Restore explicit files selectively; remove new `VaultBalanceVisibility.tsx` and `vault-visibility.css` when reverting their consumers. Never broadly restore this dirty workspace.

## Evidence

Initial biometric feature production-preview suite: **13/13 passed**. After the optional-lock clarification, the focused vault suite passed **9/9**, including no-lock direct reveal on browser/native and preservation of configured protection. Coverage includes a Chromium virtual platform authenticator actually creating/asserting a credential, biometric priority with a PIN already configured and stale local device metadata, shared PIN fallback, failed PIN, group hide, background/inactivity remask, route boundaries, missing setup, mismatched owner, late results, native success/cancellation/background bridge simulations, 320/390/1440px dialog containment, approved Accounts layouts/filter/pool behavior, Settings biometric controls, and dashboard vault privacy.

App/E2E TypeScript checks and Android widget privacy unit tests passed. Native bridge simulations do not replace an on-device fingerprint/face check. Web/Capacitor/Gradle build and physical install status are recorded in the project memory log. Stage 6 remains awaiting user reinspection; no native approval is claimed while the Redmi is absent from ADB.

Initial feature packaging completed: `npm run build`, `npx cap sync android`, and Gradle `assembleDebug` passed. That debug APK was 15,379,518 bytes. The optional-lock rebuild below supersedes it. ADB reports no attached Redmi, so installation and actual fingerprint/face verification remain pending.

## Optional-lock clarification (2026-10-26)

The user clarified that people who have not set up an app lock or biometrics should reveal balances directly. This supersedes the initial mandatory-setup policy. The initial view stays masked; Reveal balances or an eye icon shows the group without an extra prompt when there is no configured protection. PIN, registered browser credentials/account biometric settings, and owner-scoped native biometric opt-in are recognized as configuration. Already configured protection never silently downgrades after failure. The existing shared hide/remask behavior remains.

Checkpoint for this correction: `design-backups/vault_reveal_before_optional_lock_20261026/manifest.json` (five originals, hash verified). It preserves the biometric reveal-all implementation before the optional-lock correction.

Optional-lock packaging passed: web build, Capacitor sync, and Gradle assembleDebug. The updated APK is 15,379,579 bytes (26 October 2026, 00:35:49 local); seven current vault/accounts/entry JS and CSS assets byte-match dist. Focused vault checks passed 9/9 and app/E2E TypeScript checks passed. Redmi installation remains pending because ADB lists no devices.
