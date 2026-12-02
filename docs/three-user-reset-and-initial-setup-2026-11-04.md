# Three-user reset and compulsory initial setup — 2026-11-04

## Authorized scope

The user requested removal of all application data for all three existing logins while retaining sign-in access. Exact identities were resolved and guarded: ridhwans369@gmail.com, ruksanarafeek70@gmail.com and ridhwansbusiness369@gmail.com. They explicitly approved a protected backup before reset. They also chose compulsory security review with Autolock off allowed.

Automatic approval review first rejected an unrestricted database backup, then a user-scoped backup without explicit permission to retain personal records/credentials. Neither rejected command ran. After the user's explicit approval, only the three users' rows and linked records were exported to an access-restricted folder under LOCALAPPDATA/RR-Capital-Backups. Login passwords were not copied. No saved AI credentials existed. Schema definitions, scoped JSON snapshots and SHA-256 manifests were verified. The pointer is `.qa-checkpoints/three-user-reset-backup-pointer-20261104.json`; do not move raw snapshots into the repository or publish them.

## Reset completed

The reviewed snapshot held seven financial accounts, one transaction, one EMI schedule and two search-history rows. The business login's SBI account is included in this authorization, superseding the earlier instruction to preserve that login's data.

The reset ran in one transaction with exact email/UUID guards, three-login count verification, per-table backup fingerprints and refusal to repeat an already registered migration. Auth rows were hashed before/after and remained identical. User triggers were temporarily disabled only for cleared application tables and restored to their original states; FK and internal constraint triggers stayed enabled. Profile-directory synchronization remained active.

Final postflight confirms all three logins and minimal profiles remain; zero accounts, transactions, contacts, debts, EMIs, chittis, vaults, goals, notification history, search terms, AI connections or AI secret references. Profile names/usernames and app security/navigation/preferences returned to defaults. All three require setup. Necessary reset timestamps and retired request IDs remain as internal replay-protection metadata; no visible financial history remains.

The scoped backup was restored into a disposable PostgreSQL 17 container with no network/ports. Rehearsal passed reset rollback, reset commit, login invariance, authenticated setup, case-insensitive username collision handling, invalid navigation/lock input rejection, anonymous function denial and replay-boundary retention. Vault/network compatibility stubs were used only in that isolated database. Existing Chitti containers/databases were not changed. All rehearsal containers were removed.

Applied migrations only:

- `20261104050000_required_initial_setup.sql`: profile setup markers, case-insensitive username uniqueness, owner-authenticated username availability and atomic setup completion RPC.
- `20261104051000_recent_search_reset_safety.sql`: reading an empty history no longer creates a row; old bulk imports are ignored after a full-profile reset. A recreated empty history row was cleared only for the three still-unconfigured target profiles. Actual new remembered searches remain supported.

## Required setup flow

Every protected route is behind InitialSetupGate until the profile completes version 1. New profiles default to version 0. First-time steps are Profile, Appearance, Security and Navigation. Username is mandatory (3–24 letters/numbers/underscores, normalized lowercase and checked for availability); display name is optional. Appearance uses the existing Light/Dark theme.

Security requires an explicit choice. Off is valid; On requires a matching four-digit PIN confirmation and an inactivity interval. PINs use the existing device-local salted PBKDF2 storage and are never sent in the setup RPC. Biometrics remain available later in Settings. The server records the chosen interval, not the PIN.

Navigation reviews separate ordered mobile (up to three) and desktop (up to ten) shortcuts. Dashboard/full menu remain available. Settings can change these preferences later. Saving is atomic on the server, and username races produce a recoverable conflict. Errors leave the user in setup. Completed setup persists across return visits. Cached completion is owner/reset-marker scoped for offline access; a fresh reset clears both cached completion and in-memory financial snapshots and reopens setup.

Offline sync and native parsed-suggestion bootstrap mount only after setup. Search history discards in-memory pending state after an owner reset. No financial account, transaction, sample data or paid AI connection is created by onboarding. Completing setup preserves the originally requested route; the action is labelled Finish setup.

## UI and release evidence

Direction: preserve RR Capital typography, colors, 22px surfaces and liquid selectors; use a short full-page sequence rather than a long questionnaire. No new visual assets, fonts or dependencies. Global index.css hash remains `1B73C4B6BD68B80C061197A93711B1B9A5A7AFA7C824A5D68D59A304358576D3`. Mobile screenshot reviewed. Keyboard labels/focus, validation states, PIN confirmation, explicit Off choice, route limits and ordering were exercised. Reset cache behavior and pre-setup suppression of financial requests passed.

Full npm unit suite, app/E2E types and final six browser cases passed: four setup cases light/dark at 1440/390, plus both approved EMI account/help cases. Initial mobile assertions wrongly expected a desktop sidebar and were corrected to the mobile menu; a slow first-page handoff was fixed with an inner loading fallback and verified before release. Production build, Capacitor sync and Gradle build passed.

Production READY `dpl_BuGZEvff5iqtvW6y9sH3RDC56jeJ`: https://financial-os-orcin-ten.vercel.app. Immutable https://financial-4txz8lp8z-ridhwansalims-projects.vercel.app. Web/OTA `2026.11.4051937751`, native build `20261104`.

APK https://financial-os-orcin-ten.vercel.app/android/RR-Capital.apk: 13,230,341 bytes, SHA-256 `d0a0a9dbfff85332a16958855c1fd0c997692aa85cbc8abef385cfb8efbb6889`; all 179 bundled files byte-match the synced build and the existing signer is unchanged. Public static/API manifests agree; downloaded APK checksum and live desktop/mobile sign-in checks passed. OTA checksum `e83135915a398297e2f6e84666c1b19d2a68a6af302b996bdf68f5135cac7df7` verified, production Supabase correct, test origin absent.

Receipts: `.qa-checkpoints/three-user-live-reset-receipt-20261104.json`, `three-user-reset-postflight-final-20261104.json`, `initial-setup-live-receipt-20261104.json`. Source checkpoint `design-backups/before_initial_setup_20261104/`; frozen release capsule `.qa-checkpoints/initial-setup-release-source-20261104/`. No broad Git reset/clean was used.

Redmi is disconnected, so the APK is published but not installed or physically tested. Localhost returned 200. The full synchronized QA goal is still active; the next visual review is the username step. Do not mark the entire tour complete.
