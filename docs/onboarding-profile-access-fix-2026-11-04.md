# Setup profile read permission fix — 2026-11-04

The user reported Could not load your setup after the first onboarding deployment. Live catalog checks confirmed authenticated profiles use a column SELECT allowlist, and neither onboarding_version nor onboarding_completed_at was granted. The frontend's exact SELECT therefore failed before rendering the first step. This was a permission error, not evidence of a connection failure.

Applied and registered only migration `20261104053000_onboarding_profile_read_access.sql`: grant authenticated SELECT on those two columns and notify PostgREST to reload its schema. No table-wide SELECT, anonymous access, direct completion writes or access to Telegram/onboarding-security fields was added. Owner-only RLS remains active. Existing website/APK code needs no rebuild; Try again retries the corrected request immediately. No login or financial data was changed or reset again.

Hosted validation executed the exact setup read under each of the three authenticated identities. Each could read its own single profile; other rows remained invisible, Telegram reads failed, anonymous access remained denied and completion fields remained non-writable directly. Receipt `.qa-checkpoints/onboarding-profile-read-access-validation-20261104.json`.

The original isolated rehearsal incorrectly granted table-wide SELECT to compensate for ACLs omitted by schema export. That masked this production failure. The rehearsal now restores the production column allowlist, asserts the missing permission before the new migration, applies the narrow fix and checks the boundary afterward. The authenticated setup/uniqueness/reset checks then pass. Protected metadata is verified separately as the isolated administrator, not by broadening client access. Final log `.qa-checkpoints/onboarding-profile-read-access-regression-final-20261104.log`.

The disposable networkless container was removed. User visual confirmation is pending on Initial Setup → Username. Full QA remains active and incomplete.
