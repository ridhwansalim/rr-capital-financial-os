# AI account sign-in feasibility - 2026-11-01

Scope authorized: investigate only, covering hosted desktop/mobile web/PWA and Capacitor Android. No provider registrations, credentials, consent flows, inference calls, financial data transmission, billing, code changes or release deployment performed.

## Existing application evidence

GitHub repository ridhwansalim/rr-capital-financial-os visibility PUBLIC verified by gh repo view. Public visibility alone does not establish licensing or provider eligibility. Website is remotely hosted on Vercel; Android is Capacitor with bundled dist and native callback support for current app authentication. Receipt extraction runs in Supabase scan-receipt Edge Function with owner-specific encrypted Gemini key and fixed model. Settings ai_model/ai_persona are stored but do not select this backend call. Existing app-login callbacks must remain separate from optional AI provider grants.

## ChatGPT

Official Sign in with ChatGPT documentation offers identity login and separately authorized ChatGPT-plan inference. Standard website identity scopes (openid/profile/email) alone do not grant inference.

Open-source/local flow uses dynamic_agent_client initial registration, stable opaque per-host ID, system browser, PKCE/state/nonce and an HTTP loopback callback on 127.0.0.1 (not localhost). It returns a per-user/workspace issued client ID and explicitly granted plan scopes. Token storage is protected local/self-hosted runtime storage, not browser storage. Refresh, revocation, disconnect and account isolation required. Calls use public Responses API, stream:true/store:false, and available model catalog for that account. Image inputs can support receipt extraction for compatible models; preview restrictions apply.

The overview explicitly directs paid/remotely hosted apps to an interest form. Therefore live Vercel/PWA hosted inference eligibility is UNCONFIRMED. A browser-only app cannot start the required native loopback listener; a local companion would be an extra desktop installation. Android would need native callback/listener and protected storage work plus confirmed applicability; current app auth deep links are not evidence of provider acceptance. A desktop local proof does not establish synchronized hosted/mobile support. Recommend request provider confirmation for our hosted architecture before offering a production AI-login button. No request submitted.

Sources:
- https://developers.openai.com/siwc/token-sharing-open-source
- https://developers.openai.com/siwc/token-sharing-open-source/sign-in
- https://developers.openai.com/siwc/token-sharing-open-source/profiles-and-sessions
- https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference
- https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations
- https://developers.openai.com/siwc/website

## Google / Gemini

Gemini API documents OAuth instead of manual API keys. Its quickstart is testing-oriented and requires enabling Generative Language API, Cloud project, OAuth consent/client setup, proper scopes and platform-specific client registrations. Production consent verification, quota/billing attribution and token custody must be verified. Google login to RR Capital is not automatically Gemini API authorization. No basis to promise that a personal Gemini subscription funds arbitrary app API calls. Gemini CLI has Google-account login for individual users, but CLI-specific access is not proof our hosted financial app can reuse those credentials.

Sources:
- https://ai.google.dev/gemini-api/docs/oauth
- https://geminicli.com/docs/get-started/authentication/

## Claude

Help article says signed-in Agent SDK/claude-p usage can draw subscription limits. However the current SDK quickstart explicitly requires prior approval to offer claude.ai login/rate limits in third-party products. Therefore RR Capital eligibility is unconfirmed; ordinary SDK subscription functionality does not authorize our hosted integration. We must use supported API auth or obtain approval for a product login. Do not copy CLI tokens, spoof first-party clients or use consumer browser sessions.

Sources:
- https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan
- https://code.claude.com/docs/en/agent-sdk/quickstart
- https://code.claude.com/docs/en/legal-and-compliance

## Recommendation and concrete next step

Pursue ChatGPT hosted-app eligibility first; keep existing working Gemini BYOK until confirmed. Investigation complete, but no end-to-end login/inference tested and no production account-login feature implemented. Do not expose a working-looking Connect button before a supported flow exists.

Draft provider enquiry (not sent): RR Capital is a publicly hosted personal finance web/PWA application with a Capacitor Android client. We want each owner to authorize use of their own ChatGPT plan for explicit receipt-image extraction and optional financial assistance. App identity remains independent. Please confirm availability/eligibility for remotely hosted multi-user inference, browser and Android redirect options, token-storage requirements and permitted model/image/structured-output capabilities. We do not intend to access ChatGPT conversation history or redistribute one user's subscription across other accounts.
