# OpenRouter return and modern authentication fix — 2026-11-01

User authorised OpenRouter, returned to localhost, and still saw Connect. RR itself remained signed in. On the user's Chrome screen the return URL contained `code` and `state` but not RR's custom `ai_oauth` flag. The authorization material was never printed or copied. An earlier database-only fix alone did not resolve the visible loop; the actual screen evidence established the additional callback-recognition failure.

## Corrections

`src/lib/openRouterReturn.ts` recognises a code/state-only Settings return only when it matches a locally initiated, unexpired pending attempt, with the expected owner, state and PKCE-verifier presence. Existing explicit-marker returns remain compatible and still pass the strict finish validation. `AIConnectionsPanel` and Supabase's initial callback detector use this shared logic, so RR processes the OpenRouter return and the Supabase client does not mistake it for RR authentication. Future OpenRouter callback URLs use plain `/settings`; completion navigates to Integrations. No weaker state check or browser API-key storage was introduced.

The user's still-pending authorization was recovered automatically after the code update, creating the encrypted OpenRouter connection without another sign-in. A page refresh loaded its saved card. One authorised Verify action then received a real model text response: the backend stored `verification_status = verified`, and the live UI showed **Text response verified**, approximately 3.7 seconds, at 16:40 IST. This proves the selected OpenRouter automatic connection can return text; it does not prove every underlying model, image input or web search works. No financial records or adviser context were sent.

Separately, a reproducible database blocker affected AI RPCs: they checked only the obsolete `request.jwt.claim.role` setting. Current PostgREST supplies JSON `request.jwt.claims`. A valid modern service-role request was rejected before the connection insert. Migration `20261101140000_ai_rpc_modern_auth_claims.sql`, now applied, replaces only this accessor with Supabase's `auth.role()` in an explicit eleven-function AI allowlist. Function signatures, security-definer settings, ownership filters and ACLs remain. It covers connection save/get/remove/reorder/check, both AI quotas, and legacy Gemini credential helpers.

The previous SQL fixtures manually supplied the legacy setting, so their passing result did not prove modern request compatibility. `supabase/tests/ai_modern_claims.test.sql` now tests JSON-only service claims with the legacy setting empty, modern authenticated and unclaimed rejection, foreign-owner read/delete/check rejection, all eleven service-only ACLs, and legacy compatibility. Fixtures use real Vault functions inside a transaction that rolls back; no fixture data or secrets persist. The original modern-only rejection was captured before applying the correction.

## Evidence and release state

- Hosted SQL reproduction before fix: `.qa-checkpoints/openrouter-modern-claim-reproduce.log`.
- Corrected transactional integration checks: `openrouter-modern-claims-validate.log` and `openrouter-modern-claims-regression.log`.
- Pure callback tests cover matching state/owner/expiry/verifier, unrelated auth paths and blocked storage. Included in `npm test`.
- Four development-mode callback cases passed, including actual browser navigation out to a mocked provider and back with custom query flags removed, wrong-state handling and reconnect.
- Seventeen production browser cases passed across callback, verification, connection manager, receipt fallback and adviser regressions. Full npm tests, app/E2E TypeScript, lint (existing warnings), build, Capacitor sync and Android assembly passed.
- Live metadata and screen confirm a real saved, verified `OpenRouter / openrouter/auto` connection, not a synthetic-only success. Only safe metadata was queried; no keys, codes, verifiers or passwords were extracted.
- APK preview `.qa-checkpoints/RR-Capital-OpenRouter-Return-Fix-20261101.apk`; web version `2026.11.1111202112`; SHA-256 `81d2990c03efbfe17b30711bd26600e13929edbba9c99000a337e1fe55c7f133`; expected signing certificate and 173 embedded public files verified. Redmi disconnected; not installed or physically reviewed.
- Frontend remains local preview. Public website/installer unchanged; generated release metadata restored to the exact prior snapshot. Source rollback checkpoint `design-backups/before_openrouter_callback_fix_20261101/`. Keep deployed authentication correction when reverting cosmetic UI unless separately authorised.

REA reviewed the role-guard cause and scoped migration. No speculative callback remount redesign or cross-tab credential storage was added. Stay at the current QA stage until the user approves; do not infer whole-app or Android approval from the successful desktop verification.

Official reference: https://supabase.com/blog/postgrest-9 (claim-setting compatibility and `auth.role()`), https://openrouter.ai/docs/guides/overview/auth/oauth (PKCE code/state return).
