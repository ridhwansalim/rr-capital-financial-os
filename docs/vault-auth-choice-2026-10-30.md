# Vault reveal: optional lock, biometrics and PIN choice - 2026-10-30

The user rejected the previous reveal interaction and clarified the required order:

- No app PIN or configured biometric authentication: the reveal action shows balances directly without a setup or verification prompt.
- App PIN only: ask for the existing app PIN, without opting the user into device biometrics merely because the phone has enrolled hardware.
- Biometrics configured: try device verification first. If cancelled, unavailable or unsuccessful, offer the existing PIN.
- With a PIN configured, an explicit **Use app PIN** action is available before requesting biometrics. Successful verification still reveals every vault in the current view together.

## Implementation

`VaultBalanceVisibility` now checks the native biometric preference independently of PIN presence. The existing no-lock direct branch is retained. The PIN-only branch skips biometrics. Browser and native cancellation/failure converge on one PIN dialog, with readable fallback copy; the PIN field is disabled during verification so a pending check cannot erase newly typed input. An authenticated settings-read failure also permits the existing PIN, while an identity mismatch does not silently downgrade to direct reveal.

The shared controls and standalone masked-balance fallback expose Use app PIN when one exists. Selecting it does not configure a new PIN or change global lock preferences. Existing PIN hashing and attempt throttling remain intact.

Android prompt lifecycle coordination now records whether a particular failed device prompt was handed to a foreground vault PIN challenge. This handoff requires the same mounted owner/view, an existing PIN, matching current session and foreground app/document. AutoLock can avoid placing a second workspace lock over that challenge. It is not an unlock grant. An inactive/background result cannot establish the handoff; normal background locking and the existing mask-on-background rules remain. Other biometric consumers retain the default failure behavior.

Owner/view scoping, PIN failure masking, one verification per vault view, explicit hide, route/background/workspace-lock remasking and the existing inactivity timeout remain. No financial records, movement functions, schema or main theme tokens changed.

## Preservation and review

`design-backups/vault_before_auth_choice_20261030/manifest.json` preserves seven source/style/test/checklist originals with verified hashes, including AutoLock and biometric helpers. Restore explicit files or matching hunks only; the workspace contains unrelated approved changes.

This remains Stage 6. The correction awaits user reinspection; no visual or physical-device approval is inferred. Browser/native-bridge validation and current packaging results are appended below after final checks.

## Validation and packaging

- Final focused vault suite: **16/16 passed** (49.1s), including direct/no-lock, PIN-only, real Chromium virtual WebAuthn success, explicit PIN alternative, cancellation/failure/mismatch and unavailable biometrics, wrong PIN, settings-read failure, owner/route/background boundaries, native prompt/resume handoff, narrow dialog geometry and a real 30-second inactivity remask. Browser biometric success and inactivity are separate tests: the virtual-authenticator case stalled when combined with later interactions. No runtime protection was relaxed to avoid that harness stall.
- App and E2E TypeScript checks passed. Web build, Capacitor Android sync and debug Gradle build passed.
- Tests use synthetic owner/vault data and a blocked hosted backend. Native results are bridge simulations, not a physical-device biometric result.
- APK: android/app/build/outputs/apk/debug/app-debug.apk, 15,383,791 bytes; SHA-256 6c8965997bc4cb3f4b358a184ab4b928b10c9be482c09e965f8a296aa9189e0c. All 94 embedded web files match the current build. Receipt: .qa-checkpoints/vault-auth-choice-build-20261030.json.
- Redmi is absent from adb devices; installation and physical biometric/PIN review remain pending. No real financial records were changed by QA.
