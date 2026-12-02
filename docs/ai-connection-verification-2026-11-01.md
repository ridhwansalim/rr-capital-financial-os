# Easier AI setup and exact-connection verification — 2026-11-01

User authorised starting with AI-connection verification and simplifying RR's harder setup, with REA/Perry consultation. User selected OpenRouter account sign-in as the first real connection to try. Telegram, WhatsApp, a local CLI companion and direct consumer subscription sign-in are not implemented by this change.

## User flow

Provider-first selection, one relevant connection method, available-model picker and **Verify and finish**. Connection name defaults to the provider; rename, manual model ID and optional image capability are under More options. Existing connection order, add-another-model credential reuse, pause/remove and explicit Use as primary remain. Extra management controls are under Connection options. Saving alone is explicitly unverified; testing never happens automatically just from opening Settings.

OpenRouter starts with its documented `openrouter/auto` router, clearly disclosed in the form, so account sign-in needs no manual model ID. Specific models can be chosen under More options or afterward. This is a real router connection, not a placeholder model or evidence of access to every underlying model. It uses the user's OpenRouter credits, not a separate consumer subscription. Reconnect performs PKCE again and replaces the same owner-bound connection credential, preserving its ID and priority. Original wrong-state/expired/callback handling is retained.

API/local setup loads the provider's models and selects the only entry automatically when the catalogue contains exactly one. Otherwise the user chooses a model. Discovery excludes known non-text model entries where capability metadata is available. Unknown image capability defaults to off; a text check never claims vision or web-search verification.

## Verification boundaries

- `manage-ai-connections` action `verify` authenticates with Supabase Auth, selects exactly the caller's requested connection, uses its Vault secret and a fixed provider registry destination. It does not use `runAIPriority` or fall back to another RR connection.
- Test payload is a short benign connection prompt, no ledger, financial context, history, contacts or receipts. Output is bounded (512 requested tokens, Ollama 128) and provider fetch times out after 20 seconds. Quota uses the existing separate financial-AI allowance (24 provider attempts/minute/account).
- A successful status requires actual text output, not key shape, a model catalogue or a sign-in screen. Empty output, thinking-only output and incomplete Responses output do not pass. Failures use fixed access/billing/rate-limit/model/timeout/empty/unavailable codes; raw response text, provider diagnostics and credentials are not returned.
- Cloud check status/time/latency is owner-readable metadata. Migration `20261101130000_ai_connection_verification.sql` adds a random configuration revision, status fields, an invalidation trigger and service-only `record_ai_connection_check`. Credential replacement invalidates atomically in the save RPC; model/endpoint/auth/image-config changes invalidate through the trigger. Compare-and-set recording rejects a result for an older configuration. Rename/priority changes retain an applicable check.
- Local connections are authorised/quota-checked on the server, but only the user's device fetches the local endpoint. It sends no RR bearer token and uses `credentials: omit`, no redirects, CORS and a timeout. Result applies only to that device/current configuration and is not persisted as a server-confirmed result. Cancellation, owner changes and changed revisions prevent stale success.
- Credentials saved, verified text access, paused state and actual primary are distinct. Timeout means unknown, not signed out. Verification may use provider credits; the UI states this before the action.

## Validation and deployment

- Rolled-back database validation proved owner/role boundaries, forbidden client writes, key/model invalidation, stale-result rejection and rename preservation. Fixture credentials and connection metadata rolled back; financial data was untouched. Migration then applied once and the updated handler deployed.
- Full npm tests, app/E2E TypeScript, Deno check and production build passed. Lint has existing warnings. Fifteen synthetic desktop/mobile Chrome cases passed, including exact-primary failure without fallback, persisted cloud result, local caller-device/no-JWT checks, zero technical-field setup, quota/stop, OAuth callback/reconnect, cloning, adviser privacy/research and receipt routing regressions.
- UI screenshots `.qa-checkpoints/ai-verification-1440.png` and `ai-verification-390.png` inspected. Synthetic tests are not proof of real provider access.
- Initial live metadata query found zero saved AI connections; actual OpenRouter sign-in/model inference is pending the user. Unsigned verification rejected 401 and an untrusted origin rejected 403.
- Local Vite restarted at http://localhost:5173. UI remains local preview, not published to the live website. Automatic approval review rejected terminal Chrome launch with “blocked by policy”; user was given the direct Integrations link.
- Capacitor sync/Android debug build passed. Preview `.qa-checkpoints/RR-Capital-AI-Verification-Preview-20261101.apk`; web version `2026.11.1103751268`; SHA-256 `f7e4b4dc6cf2af288cf5d6d58ce356d3d318afc3c0608b1f8edf2166a1948223`; 173 embedded public files byte-verified and expected signing certificate verified. Redmi disconnected; not installed or physically tested. Public installer unchanged; build-generated release metadata restored from the exact pre-change snapshot.

Prior source preserved under `design-backups/before_ai_verification_20261101/`. Keep additive backend records if reverting UI unless separately authorised. QA remains at AI integrations/OpenRouter until actual sign-in/verification and user visual feedback; do not advance or complete the overall tour.

REA consultation: thread `01a16892-fa37-7841-9ac8-d69f46201265`. Adopted provider-first guidance/status/default naming/advanced disclosure; did not reuse Perry's single-owner credentials or local CLI authentication.

Official reference: https://openrouter.ai/docs/guides/routing/routers/auto-router and https://openrouter.ai/docs/guides/overview/auth/oauth.
