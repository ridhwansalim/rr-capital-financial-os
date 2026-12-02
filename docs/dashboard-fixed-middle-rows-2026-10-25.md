# Desktop Data dashboard: stable middle rows

The user approved the hero and Schedules rows and requested fixed, aligned middle rows on desktop. The earlier independent-height/masonry behaviour is now superseded for wide desktop dashboard containers (1120px+ available width).

- Cash flow and Accounts occupy a650px row; Recent activity and Counterparty exposure occupy a420px row, with16px gaps and the existing7/5 widths.
- Sparse results, empty account/activity filters, and Flow / Saving Pace changes keep row boundaries and the Schedules position stable.
- Lists and the cash-flow table fill their available card space and scroll internally. Budget/goal overflow is confined to the list portion, while headers and summary areas stay outside that scroll region. Overscroll remains automatic and no horizontal scrolling is introduced.
- Hero-row sizing, full-width Schedules sizing, mobile/narrow stacked sizing, theme tokens, chart interactions, range caching, data and actions are unchanged.
- Replaced the ResizeObserver-based packing hook with desktop CSS grid placement. Removed `usePackedDashboard.ts` and its Dashboard import/ref; no packing animation frame is needed.

Restore point: `design-backups/dashboard_before_fixed_middle_rows_20261025/manifest.json`. Four original files were SHA-256 verified: Dashboard, index.css, the removed packing hook, and readiness.spec.ts. Restore those four files (including the hook) to roll back this batch. Do not reset unrelated working-tree changes or financial data.

## Validation

Production responsive checks passed in light and dark at1440/1024/768/390, including existing Visuals/My360 layouts, overflow and scroll-chaining CSS. The populated desktop test passed with12 accounts and12 Chittis:650/420px paired heights; unchanged hero/Schedules heights; stable document positions across Saving Pace, empty Credit and empty Transfers filters; contained scroll regions; full-width two-column Schedules; and natural mobile height after resizing to390px. Position checks use document coordinates so browser scrolling to a filter is not mistaken for layout movement.

Inspected `.qa-checkpoints/fixed-middle-rows-flow.png`; sparse/filter screenshot: `.qa-checkpoints/fixed-middle-rows-saving-empty.png`. App/E2E TypeScript passed; lint reports only pre-existing Dashboard unused declarations. Production build, Capacitor sync and APK assembly passed. APK15368796bytes at09:13; Redmi was disconnected, so physical installation/review remains pending.

Remain on Bank360 Data review pending the user's approval. This is a desktop-only change; do not advance the QA tour or modify Visuals/mobile based on it.
