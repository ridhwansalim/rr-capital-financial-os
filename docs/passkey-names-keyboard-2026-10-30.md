# Passkey names and keyboard Auto-Lock PIN - 2026-10-30

The user approved automatic fourth-digit vault verification and duplicate-authenticator prevention. They requested provider-based default names with later renaming, keyboard PIN entry at Auto-Lock, and explicitly deferred further Kaspersky availability work. This does not approve all of Stage 6.

## Implementation

New registrations read the AAGUID from the WebAuthn attested credential data and use a bundled provider-label registry (Google Password Manager, Windows Hello and other known providers). The AAGUID and provider label are stored with the existing credential metadata. These labels are display hints only and never grant access or determine duplicate identity. When a browser hides/omits the identifier or it is unknown, the default is Passkey; the app does not guess a provider from the OS or browser.

The pre-registration name question is removed. Every saved/draft passkey has a Rename action with an inline name field, Save name and Cancel. Enter saves the local name edit and Escape cancels. The existing Save All Changes persists profile edits. Existing custom names and credential IDs remain intact; old registrations cannot be identified retrospectively from their random ID alone.

The Auto-Lock screen now accepts keyboard/numpad digits, Backspace and Delete while locked. Digits and on-screen taps share a ref-backed input path, so fast typing cannot lose digits between React renders. The fourth digit invokes the existing verifier once. Verification and the failed-attempt reset are guarded against repeat input and stale results after biometric unlock, lock changes or unmount. Modifier/composition/repeated key events are ignored; keyboard interception is removed when unlocked. Existing hashing, backoff and biometric fallback remain.

Source for AAGUID naming: https://web.dev/articles/webauthn-aaguid . Bundled label data: https://github.com/passkeydeveloper/passkey-authenticator-aaguids (retrieved 2026-10-30). No runtime provider-registry network dependency. No further Kaspersky investigation or configuration changes were made after the user deferred that issue.

## Validation and preservation

All 25 selected cases have passing evidence in installed Chrome: the main run passed 24 and one existing Android-bridge case hit Target crashed; the unchanged case passed an isolated rerun in 2.7s. Do not describe the batch as a clean 25/25 run. New coverage includes Google/Windows/unknown labels, virtual WebAuthn registration, default naming, inline rename persistence, rename layout at 390/320/1280px, keyboard digits with correction using Backspace and automatic fourth-digit unlock, plus all previous vault boundaries and biometric/PIN fallbacks. Tests used synthetic data and virtual authenticators, not real provider credentials.

Five original files are preserved in design-backups/passkeys_before_names_keyboard_20261030/manifest.json; the new src/lib/passkeyProviders.ts file is recorded for selective rollback. Main theme tokens and financial handlers were not changed. No real passkeys or financial records were created/deleted during verification.

Current Stage 6 still awaits visual reinspection and physical-device review. Packaging results follow below.

App/E2E types, web build, Capacitor sync and Gradle debug build passed. APK: 15,387,457 bytes; SHA-256 d71b8279d19b0b457b0593b444badcf39841f91eef085249e08b01c270bc4680; all 152 embedded web files checked against dist match. Receipt .qa-checkpoints/passkey-names-keyboard-build-20261030.json. Redmi disconnected, so not installed or physically verified.
