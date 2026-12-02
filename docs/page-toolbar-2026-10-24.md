# Page-specific desktop toolbar

REA consultation recommended a single opt-in page-control group on the left and global Search/Notifications on the right. Dashboard selectors stay visible inside the desktop header. Existing primary actions opt in through PageHeader.actionInToolbar: Accounts, Chittis, Calendar, Offline queue and Settings search. Notifications moves its existing tabs into the same slot. Mobile preserves the original page placement.

Bank360 was present but white on a pale header. Header-hosted selectors now use theme ink through an explicitly scoped rule; mobile floating selectors retain background sampling. The open preview was refreshed without clearing authentication or financial storage and verified with dark text on the light header.

Backup: design-backups/header_before_visibility_fix_20261024.

Validation: production build, E2E TypeScript, five-viewport selector checks, toolbar theme/action/route/mobile checks, Capacitor sync and Gradle debug build passed. Redmi absent: APK built, installation pending. User visual approval remains pending in Stage 2.
