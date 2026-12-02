# Data dashboard: compact independent stacks

Scope: Data tab only. Existing RR tokens, glass controls, financial calculations, actions, schedules, and the Visuals suite are preserved.

- Wide dashboard containers (1120px+) use a 7/5 hero split and independent 7/5 ledger stacks. Cash flow / Recent activity occupy the wider stack; Accounts / Counterparty exposure occupy the narrower stack. These cards no longer stretch to a shared row height. Schedules retain their full-width horizon.
- Accounts ends after its actual list content and padding. The list can use up to 380px on wide desktop (340px on smaller screens), rather than stopping at 240px inside a much taller card.
- Below the wide breakpoint, cards stack as Cash flow, Accounts, Recent activity, Exposure, Schedules. Scroll regions remain inside lists/tables, with automatic scroll chaining. No new card-body scrolling.
- Replaced the 36px grouped-bar strip with a full-width, 128px income/expense line plot. It uses actual selected-range buckets, a common zero-based scale, a legend, period endpoints, and native point titles formatted in INR. Single-period and empty cases remain truthful. Privacy removes plot geometry. The exact values remain in the table.
- Exposure previously filtered membership by gross direction but displayed net balances in every tab. It now shows gross receivables for Owed to You, negative gross payables for You Owe, and net exposure for All, ordered by the selected balance magnitude. Labels identify the selected measure. Total summary tiles retain both gross totals. People with both directions can correctly appear in both filtered views.

## Restore point

`design-backups/dashboard_data_before_bento_20261025/manifest.json` records SHA-256 hashes for the five preserved original files: Dashboard, index.css, VisualPrimitives, visual-primitives.css, and readiness.spec.ts. Restore those specific files and remove the two additions (`src/lib/dashboardExposure.ts`, `supabase/tests/dashboard_exposure.test.mjs`) to roll back this batch. Rebuild afterward. Do not reset unrelated working-tree changes or delete financial test data.

## Verification

- Application TypeScript and E2E TypeScript passed.
- Directional exposure tests cover dual-sided balances, offsetting zero-net balances, ordering, empty state, and input preservation. Existing dashboard visual reconciliation tests passed.
- Responsive checks passed at 1440, 1024, 768, 390 in light and dark, including My 360, unchanged Visuals geometry, horizontal overflow and scroll chaining. Assertions verify Accounts bottom padding and independent stack placement.
- Data-return entrance/counter replay and full negative-crore/privacy checks passed.
- Both live Responsively previews showed the revised Data layout without horizontal document overflow. Actual connected-account filters changed row membership, order, directional labels and values. No financial records were mutated.
- Fixture screenshots: `.qa-checkpoints/data-layout-{light,dark}-{1440,390}.png`; live desktop screenshot: `.qa-checkpoints/data-bento-1440.png`. The live mobile screenshot caught a separately opened Creator modal, so the clean fixture image is used for mobile layout evidence.
- Targeted lint completed with existing Dashboard unused-import/state/effect warnings; the new helper and plot introduced no lint findings.
- `npm run build`, `npx cap sync android`, and Gradle `assembleDebug` passed. The updated APK is `android/app/build/outputs/apk/debug/app-debug.apk`. Redmi was absent from the final `adb devices` check, so installation and physical-device review remain pending.

User approval is pending. Remain on the Data dashboard before proceeding to Visuals or later QA stages.
