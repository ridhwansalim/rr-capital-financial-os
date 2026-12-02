# Unified live LiquidSearch - 2026-10-30

User approved passkey provider naming/Rename and physical keyboard Auto-Lock PIN before this search detour. Stage 6 remains open; search awaits user approval before resuming the tour.

## Behavior

All header, mobile/drawer and Ctrl+K / Cmd+K entry points open one controlled LiquidSearch portal. The old CommandPalette source remains for preservation but is no longer mounted by Layout.

Results are grouped into Shortcuts, People, Credit Cards, Accounts, Ledger, Commitments, Vaults and Planning. Preview shows up to three per category; See all connected data expands this same panel. Recent search choices show the latest three matching terms as each character is typed. The existing account-synced history storage retains five completed terms; one-letter queries return results but are not saved as completed history terms.

The former two-character gate is now one. A 70ms debounce, immediate local shortcuts, per-open owner-keyed query cache and retained prior results prevent blank replacement screens on each keystroke. Updating results is a small nonblocking indicator. Requests are cancellation/owner guarded. Close and auth-owner changes discard cached rows and linked-reference promises. Search uses the current profile/RLS records and explicitly linked people, not the unrestricted global user directory. Card network and last-four lookup remain available.

The liquid shadows and blur are preserved. Dropdown text and a stronger translucent surface change together over dark/light backgrounds. Background detection follows painted stack order. The search anchors near the top, caps its list against the visible viewport and reserves mobile dock space. The body is locked only while open; focus is trapped, Escape/outside closes, and prior focus is restored. Main theme variables were unchanged.

## Validation and restore

Five focused installed-Chrome browser cases passed cleanly: one-letter/live retained results and background contrast/viewport containment at 1440, 390 and 320px; account-scoped recent history through both entry points; and connected people/card lookup, keyboard selection and settings navigation. Synthetic data only, no financial mutations or real credential entry. App and E2E TypeScript checks and Spotlight ordering/keyboard/currency utility checks passed. Screenshots: .qa-checkpoints/liquid-search-live-{1440,390,320}.png (before final separator text-only correction).

The test background fixture originally sat behind the app's elevated main surface; corrected to immediately below the search overlay. Browser contrast tests now assert both adaptive variants and actual computed colors, not just screenshots. Web build succeeded with existing chunk-size/deprecation warnings; Capacitor sync and Gradle debug build passed.

Restore checkpoint: design-backups/search_before_unified_live_20261030/manifest.json, four hash-verified originals plus the newly added scoped CSS. Restore selectively; the workspace includes unrelated ongoing work.

APK receipt: .qa-checkpoints/search-live-build-20261030.json. All embedded web files were byte-checked against current dist. Redmi absent from adb devices: APK built, not installed or physically inspected. Localhost5173 responds HTTP200. No changes to user data, authenticator configuration or deferred Kaspersky work.
