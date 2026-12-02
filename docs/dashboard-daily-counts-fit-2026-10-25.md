# Daily activity: counts height and scrollbar

Replaced the fixed200px Daily counts limit with the available space inside a Daily activity card that matches the natural height of Income to net flow. The waterfall card stays content-sized and independent of its neighbour, preventing a feedback loop where opening Daily counts could enlarge both cards.

A scoped ResizeObserver watches the waterfall and activity body. Coalesced updates set the peer card height and the counts viewport height after width, range, lazy-content, selected-day or disclosure changes. No scroll listener or dashboard-wide animation frame store was added.

Daily counts hides its scrollbar in Firefox/Chromium/WebView while retaining vertical scrolling, auto overscroll, keyboard focus and a visible keyboard focus ring. Only the counts region scrolls. The outer card and activity header/grid remain outside that region; no horizontal scrolling is introduced. This applies to the expanded analysis in both dashboard presentations and to desktop/mobile. Chart data, counts, theme tokens and approved main-card layouts are unchanged.

Restore point: `design-backups/daily_activity_before_fit_counts_20261025/manifest.json`, containing SHA-256-verified originals of DashboardAnalysis.tsx, visual-primitives.css and readiness.spec.ts. Restore only those files to undo this batch; do not reset unrelated source or financial data.

## Validation

- Production browser checks passed in light and dark at1440px and390px with365 daily entries: matching peer heights, counts viewport ending at the card's inner bottom, hidden scrollbar, working PageDown scrolling, automatic overscroll and no horizontal document overflow. A shorter cached date range also shrank the cards together.
- Existing visual-family, expanded-analysis and privacy tests passed in both themes. Fixture evidence recorded no financial writes.
- Inspected `.qa-checkpoints/daily-counts-{light,dark}-{1440,390}.png`.
- Application/E2E TypeScript, targeted lint, `npm run build`, `npx cap sync android` and Gradle `assembleDebug` passed. Physical Redmi installation remains pending connection.

Remain on Daily activity for user reinspection; approval has not yet been given for this revision.
