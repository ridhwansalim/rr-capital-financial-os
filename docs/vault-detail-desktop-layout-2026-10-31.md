# Vault Details desktop composition - 2026-10-31

User approved the feature and mobile view, but requested better desktop layout. Preserved the immediately preceding version in design-backups/vault_detail_before_desktop_layout_20261031/manifest.json (four verified originals).

Only desktop media rules at 1024px and above change layout. Header/actions share a row, followed by four equal metric cards. History occupies eight columns; target progress, metadata and management stack in the four-column sidebar. History stretches to the sidebar's bottom even with few entries, while only its inner list scrolls. Filters use two columns at laptop widths and four on wider screens. The content max width is 1320px. Existing mobile document order, spacings, colors, data, privacy controls and handlers remain intact. TSX changes only add semantic CSS classes.

Nine browser checks passed: desktop alignment, containment and sparse-history bottom alignment at 1024/1366/1920; existing light/dark detail-page checks with Edit, Transfer and reveal/remask interactions at 1366/390/320. App build includes TypeScript checks; E2E TypeScript passed. Web build and Capacitor sync passed, with existing build warnings. Screenshots .qa-checkpoints/vault-detail-desktop-packed-{1024,1366,1920}.png. Synthetic data only; no real financial or credential writes. APK receipt follows after Gradle completes.

Stage 6 remains on the desktop layout for visual approval. Mobile layout approval is retained; physical APK installation/review is pending the Redmi connection.

Gradle passed. APK 15393570 bytes, SHA256 c3a3d6420020424a49f47049f6cf67360f5a06dd3ff2183e8a59c52e3f064e94, 156 embedded files match dist. Receipt .qa-checkpoints/vault-detail-desktop-build-20261031.json. Redmi disconnected; not installed.
