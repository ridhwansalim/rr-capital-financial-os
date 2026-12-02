# Financial Adviser preview — 2026-11-01

The user's intended purpose for AI is broad financial advice: improve financial position, plan financial freedom, assess purchases, and support other financial decisions. Receipt extraction remains a secondary use. The previous receipt-centric connection UI was not approved.

## Current preview

- `/adviser`, linked from Settings integrations, the All pages launcher, and global search. Existing dock/rail defaults are preserved.
- Six starting topics: money health, financial independence, purchase decisions, debt/credit, savings/life goals, and investment/tax/insurance literacy. Users can ask other financial questions.
- Recognisable provider gallery in Settings, followed by the actual supported connection method. API access is not misrepresented as consumer subscription sign-in. OpenRouter account authorisation, encrypted provider API keys and local models retain the existing connection implementation.
- Advice uses enabled connections in the saved order, including text-only models. Provider errors/invalid answers advance; account authentication, invalid input, application quota and cancellation stop routing.
- Optional user-entered planning context with an explicit sharing checkbox. No ledger, vault, contact or account data is fetched automatically. Only the current context and up to six recent turns with that same context are sent. Changing context or withdrawing it excludes earlier replies based on previous details from subsequent requests. Questions themselves are sent when submitted.
- Session-only conversation, clear action, cancel action and visible responding connection/model. No automatic money movement, purchases, ledger writes or payment approvals.
- Optional live research currently uses OpenAI Responses web search or OpenRouter's web plugin, in the user's relative connection priority. Unsupported research connections are excluded. Only HTTPS citation metadata from provider tools is accepted; missing citations fail the research attempt. Price history is never a fabricated series. Search may incur provider charges. Real research quality and price-history availability depend on the chosen model and sources.
- Prompts distinguish estimates and assumptions, request missing information, require scenario assumptions for independence projections, and prohibit claims of current prices/laws without research. These are model instructions, not a guarantee of advice accuracy.

## Backend and data boundary

New authenticated `financial-advice` Edge Function checks the caller with Auth, resolves only their enabled connection, and uses the existing owner-bound encrypted credential RPC. Fixed cloud destinations only; local destinations are fetched from the client, without the RR Capital bearer token. Request body is bounded at 120 KB; input fields/history are separately bounded. Advice output is capped at 2,400 requested tokens, cloud attempts time out after 40 seconds, client attempts after 45 seconds.

Migration `20261101120000_financial_advice_quota.sql` provides a separate service-role-only allowance of 24 provider attempts per minute per account; receipt quotas are unchanged. Table RLS is enabled and direct client table/function access revoked. Validation ran in a rolled-back transaction before the migration was applied; no financial records were modified. Function deployed with explicit handler authentication and CORS; unsigned live request verified 401.

## Validation and release state

- Full `npm test`, application and E2E TypeScript checks, lint (existing warnings), Deno check and `npm run build` passed.
- Nine synthetic Chrome cases passed across desktop/mobile advice and connection flows: fallback, context opt-in/withdrawal, later-history isolation, research, quota, cancellation, connection ordering, cloning and callback state. No real owner financial writes or real provider inference occurred.
- Capacitor sync and Android debug assembly passed. Preview APK `.qa-checkpoints/RR-Capital-Financial-Adviser-Preview-20261101.apk`, SHA-256 `ca2f2594e991365dafc72e0c220565fbcc7621f6818c700dd4f419670856083f`; 173 embedded files byte-verified, expected signing certificate verified. Web version `2026.11.1080424527`.
- Local UI available at `http://localhost:5173/adviser`. UI has not been published to the live website. No Redmi connected; APK not installed or physically tested. Public installer remains approved build 20261043. Build-generated source release metadata restored to its preceding AI-preview values; no new installer/OTA release staged.
- Scoped prior-source snapshot: `design-backups/before_financial_adviser_20261101/`. New files are listed by this document; rollback must be scoped and must preserve unrelated dirty work. The additive deployed backend may remain unused if the UI is reverted.

## Remaining product work

User review is required; do not call this component approved or the whole QA tour complete. Automatic owner-authorised financial snapshots, saved plans/conversations, reminders, transaction categorisation coaching, dedicated product comparison/verified price-history feeds, and broader provider-native research adapters are future work. Direct hosted consumer-account sign-in is still subject to provider eligibility and is not implemented for ChatGPT/Claude/Gemini/Grok here.

Research references: https://developers.openai.com/api/docs/guides/tools-web-search and https://openrouter.ai/docs/guides/features/plugins/web-search.
