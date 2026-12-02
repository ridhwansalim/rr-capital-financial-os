# Shared modal motion previews

User approved the REA-informed P2P, New Transaction and Split Bill pilot on 2026-10-31. Platform-wide rollout remains pending visual approval.

## Implementation

FinancialModal accepts an optional motionKey. ModalSelectionMotion uses React getSnapshotBeforeUpdate/componentDidUpdate to measure actual field groups before and after an explicit selection commit, then animate their position/content and bounded modal height over 360ms using existing MOTION_EASING. It never clones financial DOM or remounts whole forms, does not observe mutations or animate keystrokes, and retains the current liquid cap.

ModalPresence eases actual entering/exiting sections. Exiting controls become inert and fieldset-disabled immediately. The real exiting section leaves flow while the shared boundary eases remaining layout, including the disappearing parent gap; it fades from a temporary absolute position and is removed when finished. The opacity endpoint is held before removal. Reversals retarget from current geometry/opacity; reduced-motion changes cancel and clear moving markers. Focus recovers to the active selector if a focused control is removed, inert or disabled.

The opt-in shell keeps max-height/inner scrolling and top-layer dropdown behaviour. Entry/presence animations avoid scaling form text. No dependency, schema, theme-token or financial-posting changes.

## Preview coverage

- P2P: Lent/Borrowed transitions actual person/account field groups; unchanged amount/date controls stay put.
- Transaction: Expense/Income/Transfer source group; CSS grid flows to/from two account endpoints; destination presence and conditional processing fee; vault note and inline account layout are selection-aware.
- Split Bill: allocation rows and totals respond together to mode/participant selections; Your share appears/collapses using presence. Values for exact/percentage remain in existing state.

Other modals are not enabled yet. Advanced/disclosures and remaining modal selectors belong to the later approved rollout.

## Preservation and verification

Original source and test files plus hashes: design-backups/before_shared_modal_motion_20261031/manifest.json. New helper is separately removable. User must visually approve previews before extending the pattern. Native performance/install needs connected Redmi. Validation/build receipt is .qa-checkpoints/shared-modal-motion-build-20261031.json.

Final verification:24/24 browser checks passed in a clean batch. Web TypeScript/build, cap sync and Gradle assembleDebug passed. All 163 embedded web assets match dist. Original-file backup hashes verified. Redmi absent, so installation/physical performance pending. Initial test-only fieldset assertion was corrected to assert the actual disabled input; reviewer focus/cancellation/exit-gap issues were fixed and are covered by final tests.
