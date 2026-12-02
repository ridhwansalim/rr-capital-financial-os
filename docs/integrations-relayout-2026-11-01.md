# Integrations structure and cloud-only AI connections - 2026-11-01

## User decision and REA consultation

The user rejected the preceding Integrations structure, requested REA advice, multiple built-in personas with a custom option, a dedicated fallback-order modal, and investigation of Perry-style account sign-in. Consulted the existing REA thread01a16892-fa37-7841-9ac8-d69f46201265 and Perry thread01a0e65c-7171-72e3-a55b-8b4dc8b21e43. Read only Perry engine source under C:/Users/ridhw/perry/runner/engines. No credentials copied, no Perry changes, and no provider inference initiated from those sessions.

User explicitly chose cloud-independent connections only and confirmed neither an RR Google OAuth app nor an approved RR ChatGPT integration exists. Do not add a desktop companion or silently depend on the user's computer. Direct hosted provider sign-in remains external setup work, not a completed feature.

REA recommended a single compact workspace, stable small cards, modal persona/order editors, a separate themed Telegram block, truthful verification/billing state and no forced quick-access changes. Implemented that recommendation and visually inspected desktop/mobile light layouts plus live Chrome dark persona/order modals.

## Implemented UI and behavior

- Removed the repeated AI/Integrations headings, nested large surface and max-w-3xl restriction. AI assistants now have compact cards, an Add AI action, and Adviser style / Fallback order controls. Telegram has a separate theme-token-based block. Main theme tokens/dashboard unchanged.
- Persona modal offers Balanced, Coach, Analyst, Auditor, Goal planner and Custom. Presets show a short preview with Customize this style. Custom instructions retain their draft when browsing presets. Cancel discards edits; Save persists the actual owner-bound prompt independently from profile/connection saves. Legacy Analyst/Coach/Auditor values remain compatible. Auditor is a review style, not professional assurance.
- Shared adviserPersonas.ts supplies presets, normalization and selected-preset detection. Fixed server accuracy/uncertainty rules stay above persona preferences for cloud and authorized existing local advice. No guarantee of infallibility, unconditional agreement, fabricated financial facts or hidden risk.
- Fallback order opens its own contained modal with touch/keyboard-accessible up/down buttons, enabled/paused states and the first enabled Primary preview. Reordering is a draft until Save order. Cancel leaves server order unchanged. Cards remain independently alphabetic. Existing per-connection pause/reconnect/verify/clone/remove behavior retained.
- Add AI offers cloud providers. Existing saved local connections still work and are not deleted; new local choices are hidden for the user's cloud-only scope.
- GPT, Claude, Gemini and Grok offer an explicit OpenRouter account route or direct provider API key. The OpenRouter route filters the live catalogue by family, chooses the lowest published price/reasoning options, and clones an existing owner-bound OpenRouter OAuth credential on the server when available. Otherwise it starts real OpenRouter PKCE consent. Provider remains openrouter; namespace/model ID remains exact. Each new model is unverified until separately tested. No secret enters the list/details response.
- The family route uses OpenRouter access/credits and does not reuse ChatGPT/Gemini/Claude/Grok consumer subscriptions. There are no fake Continue with [provider] buttons. Direct-login prerequisites are disclosed in the modal. Existing selected models/defaults are preserved.

## What Perry proved and what remains unconfigured

- ChatGPT: Perry uses Codex app-server account/login/start with chatgptDeviceCode, with auth owned by the installed runtime. Current official SIWC docs also support eligible personal/local or open-source clients via dynamic registration, PKCE/state/nonce, issued client IDs and protected local credentials. Hosted RR eligibility/registration is not established. Do not claim all ChatGPT account integration is impossible; do not call RR's gateway route direct ChatGPT login.
- Gemini: Perry defaults to Gemini API key; experimental oauth-personal opens a browser on the runner computer. Official Gemini OAuth needs a Cloud project, API access, consent and appropriate client configuration. Ordinary RR Google identity login and a consumer Gemini plan do not automatically grant model API use.
- Claude: Perry launches the unmodified Claude CLI login flow, not its own generic hosted OAuth. Anthropic documents restrictions on offering Claude.ai login in custom apps; hosted native-tool offerings are a separate runtime/terms design, not the current serverless RR deployment.
- Grok: Perry starts installed Grok device login and relies on the CLI's cached session. This does not establish a registered generic cloud OAuth grant for RR. Direct API keys and OpenRouter model access remain available.
- Implementing additional direct cloud account connections requires the relevant provider registration/eligibility or a separately scoped persistent per-user cloud runtime. None was silently provisioned or enabled. No partner-approval claim is made.

## Evidence and release boundaries

- Full npm tests (including persona and model-family checks), app/E2E types, Deno checks and lint (warnings) passed. npm run build, npx cap sync android and Android assembleDebug passed.
- 25 production browser cases passed in one run using the matched Playwright Chromium153: callback state/return/reconnect, exact model checks, local bearer isolation, API setup, quota/cancellation, priority/pause/clone/fallback, adviser context/research privacy, compact cards/mobile containment, persisted persona/reasoning, all four cloud model routes, preset/custom preservation and order Cancel semantics.
- Installed Chrome156 also passed all25production cases with recording disabled: JSON report expected25,unexpected0,flaky0,runerrors0. Earlier traced runs hit ERR_ABORTED and a renderer Page crashed while free memory was very low (~0.5GB). Synchronization now waits for save completion and navigation commit, followed by actual persisted-value/UI assertions. The failure cause was not conclusively attributed; do not call it a confirmed app bug or a confirmed browser-version bug. No unrelated apps were stopped and no product code/antivirus setting was altered to force a pass. Live signed-in Chrome desktop reload and dark modal rendering were also inspected successfully.
- Preview .qa-checkpoints/RR-Capital-Integrations-Refresh-20261101.apk, web2026.11.1145344812,15802876bytes,SHA256ba9f264afcc8bf9813f6ffcd64352f967ddb9185df8d62793d6bb6bd5283eea2. All174embedded public files match Capacitor assets; expected certificate29861ea2dd5c7cb073339e410d8877af38694c25914d1f1f5163f58ca60c4725 verified. Phone disconnected; not installed/physically reviewed.
- manage-ai-connections and financial-advice redeployed with shared persona helper. No new schema migration or financial data mutation. Frontend remains localhost preview; public website and installer unchanged. Restored three generated release metadata files byte-for-byte from this task checkpoint.
- Scoped rollback design-backups/before_integrations_relayout_20261101/manifest.json. New files for rollback accounting: shared/adviserPersonas.ts, src/lib/aiCloudConnections.ts, supabase/tests/ai_cloud_routes.test.mjs. Do not reset the dirty repository or remove previous authentication/security fixes.
- Current stage remains Settings / Integrations. User approval pending. Direct OAuth registration, physical Android review and the remainder of the full QA tour are incomplete.

Evidence logs: integrations-production-final.log (25matched-browser passes), integrations-chrome-untraced.json.log (25Chrome156 passes), integrations-chrome-commit-smoke.log, integrations-cloud-dev.log and integrations-mobile-preferences-recheck.log, integrations-final-unit.log, integrations-final-types.log, integrations-final-e2e-types.log, integrations-final-deno.log, integrations-final-lint.log, integrations-relayout-build.log, integrations-relayout-cap-sync.log, integrations-relayout-android.log and integrations-apk-verification.json. Visuals: integrations-layout-1440.png, integrations-layout-390.png, integrations-persona-dark.png, integrations-fallback-dark.png in .qa-checkpoints.

Official references checked2026-11-01:
- https://developers.openai.com/cookbook/articles/sign-in-with-chatgpt
- https://developers.openai.com/siwc/token-sharing-open-source/sign-in
- https://ai.google.dev/gemini-api/docs/oauth
- https://code.claude.com/docs/en/legal-and-compliance
- https://github.com/xai-org/grok-build/blob/main/crates/codegen/xai-grok-pager/docs/user-guide/02-authentication.md
