# Split a Bill layout refinement

User requested overall layout/spacing and participant amount/percentage field improvements. The wider QA goal remains paused; this is a specifically requested local refinement. Split UI is not visually approved and Customer360 remains pending.

Desktop uses two balanced columns: bill details on the left, split mode and participants on the right. Mobile stacks these sections. Participant identities have initials, full wrapping names and separate contact type; remove controls keep a dedicated column. Share fields are 132px on desktop and 100px on mobile, right aligned with explicit INR/percent affixes. Your share uses the same field alignment. Summary and fixed footer remain visible/reachable with bounded vertical scrolling where necessary and no horizontal overflow. Original theme tokens, calculations, payloads and approved selective mode transitions are retained.

Restore checkpoint: design-backups/before_split_layout_20261031/manifest.json (original TSX and shared CSS). Only split-specific styles added to shared CSS; unrelated modal designs unchanged.

Initial ten responsive/motion checks passed across light/dark themes and 1366/390/320 widths. A final mobile spacing adjustment is being checked before packaging. Synthetic backend only; no real financial submissions.

Final mobile-spacing rechecks passed (5/5). E2E types, web build, cap sync and Gradle succeeded; 165 web files byte-match APK. Phone disconnected; installation pending. APK SHA256 e91ea461d2fbcd171daad2aa0180ea8a2f21f8b70bfc9de88973b531412048fb.

## Rejected and superseded

User clarified the intended change was visual consistency with New Transaction and Track P2P, not a new layout. Removed the two-column layout and all split-specific new CSS by restoring verified originals. Selector is first in the body again. Main amount now uses the same Lucide IndianRupee22px SVG, ordinary amount label and shared input styling as P2P/Transaction, replacing the heavy rupee glyph. Paid-on field uses the same structure and DateInput classes; account dropdown uses standard transaction styling without separate wallet decoration. Removed extra header description to match peer dialogs. No calculation or mode-motion changes. Awaiting current verification and visual approval.

Correction verification: shared financial-modal.css exactly matches its pre-redesign snapshot. Ten compact/motion browser checks passed in both themes at desktop/mobile sizes. Added explicit assertions for22px rupee SVG, stroke2, shared responsive input font size and selector-first/above amount row placement. Visual screenshots of Transaction/P2P/Split compared at390px. No financial records submitted. Current correction awaits user approval.

Corrected version: E2E types, npm build, cap sync and Gradle passed. 165 webfiles match APK; SHA256 25cb445a93af3f9156121086db37a7c7f62510dfe0471fe241a8ade665a18d1b. ADB disconnected; installation pending. Receipt .qa-checkpoints/split-consistency-build-20261031.json.
