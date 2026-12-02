# Edit Account: compact shared form (2026-10-25)

User requested the approved Add Account style and a wider, shorter desktop editor.

The editor now imports the same account-entry.css and uses its 820px glass surface, two-column main grid, compact header and fixed action footer. Optional bank/issuer, last four digits, billing days, network and notes are under Optional details. Joint ownership, co-owner search and member actions are under Ownership & access. Credit sharing is one dropdown. The basic editor fits desktop and mobile without scrolling; expanded sections scroll only within the form when needed. Mobile placement reserves space above the bottom navigation.

Balance behavior remains explicit: accounts with history show their current balance and a signed ledger adjustment; accounts without history retain opening balance and tracking date edits. Existing RPC payload fields, owner checks, pool cleanup on RPC failure, confirmation before removal, and deletion protection are retained. The previously uninvoked async history loader is now actually called. Type/opening changes, Save and Delete remain blocked until history is checked.

Restore checkpoint: design-backups/edit_account_before_compact_20261025/manifest.json. Original EditAccountModal.tsx, account-entry.css and readiness.spec.ts were copied and SHA256 verified. Preserve the already-approved Add Account changes and unrelated worktree edits when reverting.

Known separate QA follow-up: the old deduction-flow E2E test reached and verified the intended Transaction account, but its cleanup click on Close transaction was intercepted by the desktop utility header. Track that overlay interaction in Stage 7; the editor test now ends after its stated account-selection assertion. No Transaction source change was made in this task.

Final test/build/device status is recorded in the project progress log. This revised Edit Account version requires user reinspection; no live account changes were saved.

Final validation: 5 targeted Edit Account browser tests and 2 Add Account responsive regressions passed. App/E2E TypeScript, web build, Capacitor sync and Gradle debug APK passed. APK 15,370,883 bytes; embedded EditAccountModal JS/CSS match dist. Redmi disconnected, so install and physical review remain pending.
