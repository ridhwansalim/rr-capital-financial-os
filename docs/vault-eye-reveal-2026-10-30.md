# Vault balances: one eye action - 2026-10-30

## Current interaction contract

This supersedes the separate Reveal balances and Use app PIN buttons introduced earlier today. The eye beside any masked balance is the only unlock entry; clicking it reveals every vault in the current view after the applicable check. The same eye hides all balances again. The user's second scenario is interpreted as PIN-only, consistent with their clarification that biometrics cannot be configured without a fallback PIN.

- Biometrics and app PIN enabled: request biometrics first. Cancellation, unsuccessful/mismatched verification or unavailable device authentication leads to the existing app PIN dialog. A declined biometric check never becomes a direct reveal.
- App PIN only: request that PIN directly.
- Neither enabled: reveal without a verification/setup dialog.

Header authentication buttons and standalone PIN actions were removed. Eye controls show progress, disable overlapping requests and report the revealed state accessibly. Header content only reports verification status/errors. Existing group, owner and view boundaries are retained, including hide on navigation, workspace lock, backgrounding and 30 seconds of inactivity.

## Settings consistency

The app PIN field is available even when Auto-Lock is off. A PIN is required before enabling biometrics or registering a browser authenticator, and is checked again before saving an enabled biometric preference. Removing the PIN is refused while saved or draft biometrics are enabled; the user must save biometrics off and disable Auto-Lock first. PIN values are still stored only as the existing salted device-local verifier. Existing protected configurations on other/older devices do not silently become unprotected.

Retained registered browser devices no longer override an OFF biometric preference. Native verification also respects the account switch and device opt-in. A missing/unavailable registration with an existing PIN takes the PIN path.

The shared LiquidSwitch now reconciles its animated position and internal checked state with its current controlled prop after settling. This fixes the case where a rejected enable request visually/internally remained on and made the next tap turn it off again. Async native verification can leave the preference off until it succeeds.

## Preservation and separate finding

Nine source/style/test/checklist originals are preserved with verified hashes at design-backups/vault_before_eye_only_20261030/manifest.json. Restore only explicit files/hunks; unrelated approved work remains in the dirty checkout.

An additional Settings theme-scroll test fails with a 2177 to 1947 scroll shift. The same failure reproduced in an isolated build loading the preserved pre-change Settings and LiquidSwitch source, with no replacement of the user's running previews. This is a pre-existing issue for the later Settings review. Evidence: .qa-checkpoints/vault-eye-settings-scroll-preexisting-trace.zip and matching error-context.md; baseline config .qa-checkpoints/pre-eye-settings.config.ts. The original theme-scroll test was preserved, and no theme tokens or theme transition code changed.

This remains Stage 6; automated checks do not imply user approval or permission to advance.

## Verification and Android package

All 20 targeted cases have passing evidence: the final batch passed 19 and one browser-cancellation case timed out before its first eye control appeared; that unchanged case passed an immediate isolated rerun (2.3s). The earlier batch also passed all 18 vault cases. Coverage includes the three requested states, real virtual WebAuthn success, PIN fallback/refusal/mismatch/unavailable paths, wrong PIN, retained credentials with biometrics OFF, PIN prerequisite/removal guards, switch keyboard/assistive semantics, mobile dialog containment, owner/route/background masking and real 30-second inactivity. This is not a claim that the final batch was a clean 20/20 run. The additional pre-existing theme-scroll failure above remains recorded for Stage 11.

App/E2E TypeScript, npm run build, npx cap sync android and Gradle assembleDebug passed. Tests use synthetic owners and blocked hosted-backend requests, without changing real financial data. Native lifecycle behavior was exercised through a bridge simulation; physical biometrics remain unverified.

APK: android\app\build\outputs\apk\debug\app-debug.apk, 15,383,562 bytes. SHA-256: 4f3c3eac9233e80006615647083ca271bb47ae7262d89e19ce5db42ae79ecf5f. All 152 checked embedded web files byte-match the current dist. Receipt: .qa-checkpoints/vault-eye-only-build-20261030.json. ADB has no connected device, so this APK has not been installed on the Redmi. Keep Stage 6 active pending user reinspection.
