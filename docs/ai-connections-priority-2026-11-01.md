# Multiple AI connections and priority routing - 2026-11-01

## User requirement

Multiple saved AI providers/models, with sign-in preferred as a connection method, API keys next, local LLMs supported, and an explicit user-defined order (for example Claude, GPT, Gemini). On provider failure, advance immediately without retrying the failed provider. Preserve existing financial behavior and main theme. Baseline: design-backups/before_ai_connections_20261101/manifest.json.

## Implemented

Settings Integrations now contains AIConnectionsPanel: Sign in / API key / Local models with the existing liquid glass switcher and universal AppSelect. Provider/account model discovery plus manual ID fallback. Connections can be renamed, edited, paused, removed and moved up/down. Add model reuses an authorized connection by copying its credential server-side into a separate encrypted reference, so priorities and disconnect remain independent. Up to24 connections per owner. Native sign-in uses the documented headless OpenRouter one-time authorization code; web uses a state/PKCE callback. Native flow is implemented but physical device verification remains pending.

Available adapters: OpenRouter, OpenAI, Claude/Anthropic, Gemini, Grok/xAI, Mistral, Groq, Together, DeepSeek; local Ollama and LM Studio/OpenAI-compatible servers. Model IDs/capabilities come from user/account discovery or explicit choice, not a stale static dropdown. Persona remains in profile settings, legacy model database column retained for compatibility; no claim Persona changes deterministic receipt extraction.

Working third-party account flow is OpenRouter OAuth PKCE (S256/state, ten-minute owner-scoped pending authorization, server-side exchange into Vault; key never returned to client). OpenRouter usage uses OpenRouter credits, not a user's separate Claude/ChatGPT/Gemini/Grok subscriptions. ChatGPT/OpenAI are distinguished: OpenAI API connection is supported, hosted ChatGPT plan sign-in eligibility is not confirmed. Direct Claude product OAuth needs approval; Grok third-party consumer sign-in is unconfirmed; Google Gemini OAuth requires a provisioned Cloud client. UI explains these as unavailable; no fake connection status or borrowed CLI credentials. No provider request submitted, no provider account signed in by agent and no paid inference sent.

Client runAIPriority implements enabled order, image capability skip, single attempt per provider,15-second timeout per connection, progress, immediate next on HTTP/provider/output/network failure, cancellation and no fallthrough after app auth/input/quota failures. It currently powers the app's existing AI task: receipt extraction into an editable Transaction draft. It does not auto-post transactions or send the user's complete ledger. A reusable task runner is exported for future AI features. Receipt image may reach the next enabled provider on fallback; UI says so. Local requests go directly from device to configured model host without RR Capital JWT or cloud API credentials. HTTP supported only on loopback, remote model hosts require HTTPS/CORS. Native cannot reach a PC through its own localhost; use a reachable HTTPS server. Auth-required local servers are not implemented. Actual providers/models must be connected by the owner before live validation.

## Data and rollout

Additive migration20261101110000_ai_connections applied to linked project hnebvwfgsotrknxpgpmv; recorded once in schema_migrations. Public ai_connections metadata owner SELECT RLS; no client DML. Private secret refs have no client access. Save/get-secret/clone-via-save/reorder/delete RPCs restricted to service_role; edge handlers validate the Auth bearer user and always use that owner. Order changes require exact owner-ID set, reject duplicates/foreign IDs. Secrets encrypted with Supabase Vault. Existing Gemini keys migrated into independent encrypted connections; removing a migrated connection also removes a matching legacy key. Other old-client key flows remain supported, older receipt calls without connectionId still work. No financial data reset, new sample account, transaction or balance change.

manage-ai-connections and updated scan-receipt functions deployed. Cloud provider URLs fixed in registry, never taken from user URLs. Arbitrary local model endpoints are fetched only by the client. vercel.json connect-src permits user-selected HTTPS servers and HTTP loopback while preserving script/frame/object policies; this broadens outbound HTTPS destinations and is needed for configurable local HTTPS tunnels. The UI deployment/public installer/release manifests are NOT published; current website release stays unchanged until visual approval. Backend additions are live and backward compatible. Local APK separate preview.

## Evidence

Full npmtest incl new test:ai-connections passed; app and E2E TypeScript, lint(existing warnings), Deno checks passed. Isolated PostgreSQL test used real Vault extension: legacy credential preservation/migration, owner RLS, forbidden client secret access/DML, cross-owner same-size reorder rejection, owned deletion and matching legacy revocation. Scratch DB removed; Docker returned to stopped state. Live verification shows migration_count1, owner_rls true, client_can_read_credentials false. Live unsigned requests to both functions return401. No real keys or receipts were used.

Ten final browser regressions passed: desktop1440/mobile390 manager/reorder/pause/add-model, mocked OpenRouter callback state+key custody, Claude->GPT fallback without Gemini call or financial writes, reuse existing connection, local failure->cloud with no Authorization header sent to local server, quota stops remaining chain, compact transaction prompt, Settings search and global search. Pure unit tests cover provider wire formats, malformed output, disabled/image skips, timeout, abort and quota stops. Logs .qa-checkpoints/ai-connections-*. No claim of successful real provider account connection/inference or physical Redmi validation.

## Rollback and pending review

Scoped pre-change source snapshots retained; do not wholesale reset dirty repository. Keep additive backend data during a UI rollback unless user explicitly authorizes deleting newly connected credentials. New files and migration listed in this document. Current QA target: Settings Integrations AI connections. Direct subscription sign-in gates and actual-account authorization remain external prerequisites; overall QA goal incomplete. Telegram/native capture/Updates and earlier outstanding transaction/unified Savings/native reviews remain pending.

Sources:
- https://openrouter.ai/docs/guides/overview/auth/oauth
- https://developers.openai.com/siwc/token-sharing-open-source
- https://code.claude.com/docs/en/agent-sdk/quickstart
- https://ai.google.dev/gemini-api/docs/oauth
- https://docs.x.ai/developers/quickstart
- https://docs.ollama.com/api/generate
- https://lmstudio.ai/docs/developer/openai-compat

Preview receipt: {"versionCode": 20261101, "webVersion": "2026.11.1053717850", "bytes": 15786783, "sha256": "1cf37ac6c0de745e1dc6946c7669269bdf6d0fd17867c08597170ecf62d1bfe1", "embeddedFilesVerified": 171, "browserCasesPassed": 10, "additionalVisualCasesPassed": 2, "backendDeployed": true, "webUiPublished": false, "installed": false, "realProviderInferenceTested": false}. APK .qa-checkpoints/RR-Capital-AI-Connections-Preview-20261101.apk; expected signing certificate verified. Two additional layout capture cases passed; desktop/mobile screenshots visually inspected. Redmi absent; not installed.
