export type ReleaseNotes = {version:string;releasedAt:string;brief:string;details:string[]}

export const currentRelease: ReleaseNotes = {
  "version": "2026.10.31",
  "releasedAt": "2026-10-31T21:00:00+05:30",
  "brief": "Month-end recording release: unified entries, People 360, account-scoped offline retry and responsive navigation.",
  "details": [
    "Record income, expenses and transfers with separate processing fees, people tags and India-time occurrence dates.",
    "People 360 includes filterable history, contact repayments and confirmed non-cash balance offsets; registered people approve shared adjustments.",
    "Desktop sidebar and mobile navigation retain the liquid-glass theme with compact, contained entry dialogs.",
    "Savings uses unified vaults/goals with PIN fallback and optional biometric reveal.",
    "Owner-authorized financial and profile resets restore fresh setup defaults and prevent old offline drafts, device locks and parsed suggestions from returning.",
    "Settings visual redesign and remaining minor UI polish are deferred to the next release."
  ]
}
