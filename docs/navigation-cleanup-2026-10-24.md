# Navigation cleanup — 24 October 2026

Mobile More pages excludes destinations already in the bottom dock and header. Desktop Notifications remains in the header; duplicate expand controls and Workspace/Dashboard header context are removed. Top utilities stay fixed. Sidebar and drawer selection now has an animated vertical liquid glass cap.

Dashboard introductory copy is removed. Schedules presents the existing eight-item preview as structured entries with monthly amounts, installment progress, remaining estimates and next-due links. Financial calculations and theme tokens are unchanged.

Restore point: `design-backups/hybrid_navigation_before_cleanup_20261024`; all five hashes verified.

Validation: production build, E2E TypeScript, eight targeted tests across runs, Capacitor sync and Android debug build passed. Live desktop/mobile DOM has no horizontal overflow. Screenshot capture stalled; visual approval remains pending. Redmi absent from ADB: updated APK is built, not installed.

Continue Stage 2 navigation/Schedules review; do not advance without user approval.
