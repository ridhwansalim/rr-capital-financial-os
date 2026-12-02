# Add Account: compact entry form (2026-10-25)

The Add Account review remains on this modal until user approval.

- Main form: Liquid/Credit Line family, account type/name, opening balance and tracking date. Credit adds limit and one sharing selector.
- Sharing selector: Individual limit, an existing owned shared pool, or an ungrouped owned card. Existing pools show their limit read-only; linking a card names the new pool after the new account.
- Bank/issuer (previously Institution), last four digits, network, billing days and notes remain available under collapsed Optional details.
- Joint-account search remains available on demand; results now flow inside the scrollable body rather than extending outside it.
- Desktop dialog is up to 820px wide with two field columns and three optional-detail columns. At 1440x900 both the basic credit form and expanded optional details fit without scrolling.
- Mobile basic form fits at 390x852. Dialog stays above the bottom dock; shorter viewports/expanded optional details scroll vertically in the body only. Header and Create Account footer remain visible. No horizontal scrolling.
- Uses existing theme tokens and the existing liquid glass cap. No theme-token, Dashboard or Edit Account changes.

Restore checkpoint: design-backups/add_account_before_simplify_20261025/manifest.json. Original AddAccountModal.tsx, index.css and readiness.spec.ts were copied and SHA256-verified before edits. The new src/components/account-entry.css has no prior version; remove its import/file when restoring the old modal. index.css was backed up but not changed for this task. Do not reset unrelated worktree changes.

Validation: four targeted production-browser tests passed: dated opening-balance submission; light/dark layout at 1440x900, 1024x768, 390x852 and 320x568; and synthetic submissions for individual/existing-pool/linked-card credit plus switching back to Liquid. The tests block non-synthetic backends. Existing owner checks and account-link rollback are retained. No live account was created.

APK build/install status is recorded separately in the progress log; no physical-device review should be inferred from browser checks.

Build status: npm run build, npx cap sync android and Gradle assembleDebug passed. APK size 15,370,787 bytes; embedded Accounts assets match dist byte-for-byte. Redmi was disconnected; installation and native visual verification are pending.
