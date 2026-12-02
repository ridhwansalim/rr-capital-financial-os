# Transfer entry size flick

User approved P2P selective transition and reported that entering Transfer briefly enlarges/recentres the Transaction modal; leaving Transfer does not.

Reproduced in a real browser frame trace: modal height469.140625px before/after, peak477.140625px; top187.421875px before/after, minimum183.421875px. To Account label temporarily became32px tall instead of16px while its grid column expanded from zero.

Fix is one scoped CSS rule: .fm-transfer-accounts label {white-space:nowrap}. No P2P, state, data or shared motion changes. Previous files/hashes: design-backups/before_transfer_size_flick_fix_20261031/manifest.json.

New regression samples every animation frame for950ms for Expense->Transfer and Income->Transfer, checking no height/top overshoot or label wrapping. Cases cover light/dark at1366,390,320px. Shared Transaction motion/draft/validation and compact modal regressions included. Build/verification receipt: .qa-checkpoints/transfer-size-flick-build-20261031.json. Current Transaction preview awaits visual reinspection; native install pending Redmi connection.

Final verification:16/16 browser cases passed in one batch. npm run build (including types), cap sync android and Gradle assembleDebug passed; all 163 embedded web files match dist byte-for-byte. Original backup hashes verified. Redmi disconnected, installation pending.
