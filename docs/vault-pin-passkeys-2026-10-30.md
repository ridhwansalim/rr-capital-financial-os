# Automatic vault PIN checks and browser passkeys - 2026-10-30

## Current behavior

The user requested automatic verification as soon as a four-digit app PIN is entered, duplicate authenticator prevention, and access to compatible passkey providers including Windows Hello, Google Password Manager and Kaspersky Password Manager. They confirmed that their screenshot came from Chrome. This remains Stage 6 of the synchronized tour.

The vault PIN input now submits its sanitized four digits directly to the existing PIN verifier. Three digits never submit. The separate Verify button is removed; pending feedback replaces it. A working ref and disabled input prevent overlapping checks; incorrect input clears once without effect-driven retries. Existing PIN hash/backoff, authenticated owner/view checks, native foreground checks and masking on navigation, background, workspace lock and inactivity remain. The workspace keypad already checked its fourth digit automatically and retains that behavior.

## Browser registration and reuse

- New shared src/lib/webauthn.ts handles canonical base64/base64url IDs, same-site credential descriptors and metadata. Old entries without RP metadata remain eligible; entries explicitly registered for another hostname are excluded from the current site's request.
- Registration uses a stable opaque SHA-256 account handle and excludeCredentials from existing entries. Standards-compliant authenticators reject an already registered credential with InvalidStateError, shown as a readable already-registered message. This prevents new duplicate registrations on that recognized authenticator without treating a shared provider name as a physical-device identity.
- Removed the forced platform-only creation restriction. User verification is still required, and resident credentials are preferred. The browser/provider handles the picker.
- Store returned transports, RP hostname, origin and attachment with each new record, and reuse its transports for both vault reveal and workspace unlock. Existing entries' metadata is not guessed. The duplicate browser unlock validator in AutoLockProvider now calls the same existing WebAuthn validation helper as vault reveal.
- Registration is single-flight, disables its controls while pending and aborts on owner change/unmount. It checks the current session owner before retaining a result. Naming is an optional inline field instead of an additional blocking browser prompt; profile changes still require the existing Save action.
- Existing records with different IDs are preserved. Exact byte-equivalent ID aliases are normalized for comparison; no actual passkeys or old authenticator entries were deleted from the user's account/provider.

This remains a local convenience lock over an existing Supabase session, not a new server-side passwordless account-login protocol.

## Provider availability and evidence

The Chrome/Windows picker is controlled by those clients. Removing an app restriction permits compatible providers; it cannot force Windows Hello, Google or Kaspersky to appear without a usable provider and a matching passkey for the site. Localhost and other hosts have separate RP scopes. Kaspersky supports passkeys through its app and browser extension. Read-only inspection found Kaspersky Password Manager 26.0.87.1 in Chrome's last-used Profile 1, with an empty disable-reasons list; an explicit enabled-state field was absent. This does not prove that its passkey handler is unlocked/active in the user's current window. No Chrome, Windows or Kaspersky configuration was changed, and their real credential stores were not modified.

Primary documentation consulted:

- https://web.dev/articles/webauthn-exclude-credentials
- https://developers.google.com/identity/passkeys/developer-guides/server-registration
- https://developer.chrome.com/blog/passkeys-updates-chrome-129
- https://www.kaspersky.com/blog/full-guide-to-passkeys-in-2025-part-1/53688/
- https://www.kaspersky.com/about/press-releases/kaspersky-reveals-half-of-2025s-compromised-passwords-were-already-leaked

## Validation and preservation

All 24 targeted cases have passing evidence in installed Chrome 156.0.8078.49: the final batch passed 23 and one PIN-input case reported a renderer crash; that unchanged case passed an isolated rerun in 4.3s. This is not a claim of a clean 24/24 batch. The machine reported only 223 MB free physical memory near the crash. The bundled test browser also stalled around the new passkey flows; actual installed Chrome completed the four new passkey cases in 8.1s. No runtime protections were relaxed to bypass those test-browser issues.

Coverage includes automatic PIN checking only on the fourth digit, one wrong-PIN attempt, all previous vault protections, a real browser WebAuthn ceremony with a DevTools virtual internal authenticator, duplicate rejection, adding a second virtual USB authenticator, stable account handles, exclusion descriptors, stored transports, same-site scoping and legacy IDs, registration cancellation on leave, single-flight behavior, workspace PIN fallback and existing switch semantics. Tests use synthetic accounts and blocked hosted-backend requests. No real financial records changed. They do not prove real Windows Hello / Google / Kaspersky provider operation; that awaits user reinspection.

App and E2E TypeScript, npm run build, npx cap sync android and Gradle assembleDebug passed. Restore checkpoint: design-backups/vault_before_pin_auto_passkeys_20261030/manifest.json (six hash-verified originals; new helper file recorded). Keep unrelated approved changes when reverting. The previously isolated Settings theme-scroll issue remains for Stage 11.

APK: android\app\build\outputs\apk\debug\app-debug.apk, 15,384,206 bytes; SHA-256 f895f6bbfb004dcc81a688c040b0315e2ce37ec4e4b6d70556eefa56d9cd24a2. All 152 checked embedded web files byte-match dist. Receipt: .qa-checkpoints/vault-pin-passkeys-build-20261030.json. Redmi absent from ADB; APK not installed and physical-device verification remains pending. Stage 6 awaits reinspection, not automatic advancement.
