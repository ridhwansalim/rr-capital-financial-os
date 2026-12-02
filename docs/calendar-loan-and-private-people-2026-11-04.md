# Calendar loan linking and private people — 2026-11-04

The user approved the loan-account screen, then asked whether a remaining EMI schedule duplicates outstanding debt and reported that New EMI Schedule could not add a private/shadow person. They also asked why both proxy forms looked identical.

## Current behavior and example

An existing loan has original principal ₹1,00,000 and outstanding principal ₹80,000 after two payments. Keep these values in Accounts. Create a Personal EMI schedule linked to that account, with ₹10,000 monthly and eight remaining monthly due dates, starting with the next unpaid date. Schedule insertion creates no payment or additional loan debt. The loan stays at ₹80,000 until payments are recorded. The Calendar tracks the remaining eight installments; it does not reconstruct two historical payments. Keep the original ten-month tenure in the loan reference details.

If a ₹10,000 payment is entirely principal, the next outstanding is ₹70,000. If the payment contains interest/fees, enter the lender's actual included charge amount; only the remainder reduces principal. Do not record the same scheduled payment again in Transactions.

Proxy I pay means the initiator pays the lender and the other person repays the initiator. Proxy They pay reverses those roles. Both need the same schedule/principal/person details, but create opposite peer-debt directions. They are not the correct route for a user's own bank loan. Registered peers require approval; private contacts use the existing owner-managed backend path.

## Fixes

- Restored the missing Add as private contact action for typed names. The contact is created only when saving; checked insertion errors stop the EMI proposal. Client-generated UUID avoids dependence on INSERT RETURNING visibility. A successfully created contact stays selected if proposal submission fails, so retry does not create another contact.
- Required an explicit existing-person selection or new-contact action before proxy submission. Search debounces at 250ms and ignores stale responses.
- Added payment-direction guidance and animated labels Who repays you / Who do you repay, plus source-account wording for each direction. Existing liquid cap, modal transitions and theme remain.
- Moved the existing personal linked-loan selector out of the advanced disclosure. Corrected the obsolete guidance that told users to record loan interest separately; current scheduled payments collect the included charges themselves.
- No changes to debt/payment RPCs, existing outstanding balances, financial records or database schema.
- Checkpoint: `design-backups/before_calendar_people_clarity_20261104/`.

## Verification

Full unit suite and app/E2E TypeScript checks passed. Two new isolated browser cases verify Personal EMI schedule-only insertion, both proxy directions, new private contacts and contact reuse after a failed proposal. They passed at 1440/390. Eight built-preview cases passed including those two and six existing loan creation/payment cases in light/dark at 1440/390/320. An earlier development-server regression run timed out during page lazy-loading before reaching the modal in five cases; built-preview reruns passed.

Production build, Capacitor sync, Gradle assembleDebug passed. Native build `20261102`, versionName `2026.11.4`, web/OTA `2026.11.4023548519`. APK is 13,168,875 bytes, SHA-256 `d5166ae0d9a45cf48dfb5b96b9d891f515d285a09171bb24d77e2171017eba81`; all 175 bundled assets match the synced build. Signer remains `29861ea2dd5c7cb073339e410d8877af38694c25914d1f1f5163f58ca60c4725`.

After-implementation UI review: screenshot inspected at mobile width; modal remains viewport-contained with vertical body scrolling, no horizontal overflow, and a visible footer. Direction changes use the existing changed-content motion. No theme, font, image or dependency additions. Explicit person/loan input labels preserved or added. Physical Android review remains pending because ADB reports no connected device. Full QA goal remains active.

## Published release

Production READY `dpl_6tq24faqzvQLWQZufovg8TFK41BK` at https://financial-os-orcin-ten.vercel.app; immutable URL https://financial-nao5civ42-ridhwansalims-projects.vercel.app. APK download https://financial-os-orcin-ten.vercel.app/android/RR-Capital.apk. Downloaded APK hash and length match the evidence above; static/API manifests agree. Live sign-in passed at 1440/390 with no overflow, page errors or write requests. OTA archive checksum verified: `80170797693f1abcedc26d731111e68b4e33cf1224808cb8a8d08cfec2ed51d5`; production backend verified and test origin absent. Local OTA metadata aligned with the published archive.

The first upload had no established connection and no accepted deployment; stopped only that exact process and switched to CLI archive upload. Cloud build and publication succeeded. One read-only installer download reset its connection; retry passed. Source capsule `.qa-checkpoints/calendar-people-release-source-20261104/` and receipt `.qa-checkpoints/calendar-people-live-receipt-20261104.json`. Previous production https://financial-optcaxzyh-ridhwansalims-projects.vercel.app retained. Redmi disconnected: no on-device installation or physical testing claimed. User review of this Calendar change is the next QA gate.
