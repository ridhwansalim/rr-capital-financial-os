# Vault movements in Transaction Transfer - 2026-10-30

User approved replacing the standalone Move Money form with the existing New Transaction modal. Stage 6 remains on the new contribution/withdrawal UI pending visual approval.

## Interface and preserved accounting

Transaction Transfer source/destination selectors now group Accounts and Savings Vaults. Vault choices show names only; no masked vault balances are exposed. Add money and Withdraw on vault cards/activity open this same modal with the vault endpoint prefilled and an eligible bank/cash/wallet counterpart selected. Selecting a vault automatically makes the other endpoint an eligible real account. A vault-to-vault payload is rejected by the resolver. Income/Expense continue to use real accounts only, and switching type clears vault endpoints. The original standalone movement form is removed, while recent activity and all create/edit/masking controls remain.

Vault endpoints use a vault: prefix, resolved before ordinary account foreign keys or the offline outbox are constructed. Contributions/withdrawals call the existing atomic adjust_savings_vault_balance RPC, preserving owner checks, permitted liquid account types, server-side insufficient-balance validation, marker-linked ledger/history records, unchanged real bank balances and unchanged net worth. Only excluded reserved funds affect spendable liquidity. No schema migration or new financial posting engine was introduced.

Existing vault behavior is preserved: movements record today with a generated description and require an internet connection. Those fields display read-only in vault mode, with explanatory copy. Templates, scanning, reference tags and fees remain available for ordinary transactions; they are hidden for vault movements because the existing vault RPC does not accept them. Ordinary transfer date/description/fee/offline paths remain unchanged. There is no claim of offline queuing for vault movements; offline attempts retain the open draft with a clear message.

An owner-inclusive intent key retains an unresolved request ID in module memory across modal close/reopen. A confirmed receipt clears it so a later intentional contribution of the same amount is a new movement. The unresolved map is not persisted across a full page reload (same limit as the former page-local request ref). Submission uses a synchronous single-flight guard and a bounded request wait; backend insufficient-balance errors become fixed safe copy. Snapshot and dashboard invalidation follow successful acknowledgement.

## Verification and restore

Fifteen focused browser cases passed before final retry-state hardening: six existing compact quick-entry cases in light/dark at 1366/390/320, eight new vault-transfer cases, and the existing PIN reveal/hide/remask boundary case. After request-state hardening, all eight vault-transfer cases passed again; the expanded retry case also passed an isolated final run. Coverage includes grouped choices, both prefilled directions, mode changes, automatic eligible-account selection, ordinary account transfer RPC separation, no vault outbox entries, offline draft retention, safe insufficient-funds errors, request-ID reuse after close/reopen, and a fresh ID after confirmed success. Tests used only a synthetic backend; no real financial records or credentials were changed.

App/E2E TypeScript checks passed. Pure endpoint guard checks passed for contribution/withdrawal, ordinary transfers, foreign/missing vaults, credit sources and vault-to-vault rejection. Web build and Capacitor sync passed; existing chunk/deprecation warnings remain.

Four original files are hash-verified in design-backups/vault_before_transaction_transfer_20261030/manifest.json, which also records new src/lib/vaultTransfer.ts. Restore only these files selectively; unrelated workspace changes must be retained. Main theme tokens were not changed.

Screenshots: .qa-checkpoints/vault-transfer-{light,dark}-{1366,390,320}.png. Packaging receipt and current device availability are recorded below after the Android build completes.

Gradle debug build passed. APK: 15387079 bytes; SHA-256 828dbf0c266ee2b39205113b8d15fcb000121fe1804388f48a650f93d38828a7; all 153 embedded web files match dist. Receipt .qa-checkpoints/vault-transaction-transfer-build-20261030.json. Redmi absent from adb devices; APK not installed or physically reviewed.
