# Selective modal exit/reveal

User referenced Dashboard Financial overview and clarified a smooth outgoing transition before incoming reveal, explicitly only on visibly changed content. REA re-reviewed the actual PageMotion implementation and selective modal changes.

The unchanged Dashboard heading frames are now shared from lib/motion.ts: opacity0 and clipPath inset(0 100% 0 0) to full reveal over600ms with existing MOTION_EASING. ModalChangeText retains one visual span: old words wipe/fade out over200ms, the displayed string swaps, then the new string uses those exact frames. Latest accessible text remains current. Rapid selection changes cancel/retarget the visible state; reduced motion is immediate. A supplied selectionKey prevents number typing/refetches from replaying selection motion.

ModalSelectionMotion now only eases actual measured position changes and bounded modal height; it does not fade field groups or replay content based on a type key. P2P changing labels are leaf text; input/select/amount/date/description remain still. Transaction From Account does not animate Expense-to-Transfer because its string is unchanged. Active pilot AppSelect closed values use selective text replacement, with initial read immediate. Native values and label accessibility remain current.

Split allocation cells use actual outgoing inert/disabled controls, preserving previous visible React children while exiting; new controls reveal after200ms and cannot receive focus during that delay. Stable slots keep participant names/remove buttons still. Only the changed Your share number reveals; Bill text stays static. Presence sections use the same left-to-right reveal and no gratuitous translate. No financial DOM clone, duplicate active validation fields or whole-form remount.

Preservation: design-backups/before_selective_modal_reveal_20261031/manifest.json, alongside the previous shared-motion checkpoint. Current shared previews remain P2P, Transaction and Split Bill. Other modal rollout and remaining disclosures are still pending approval.

Verification/build receipt: .qa-checkpoints/selective-modal-reveal-build-20261031.json. No real financial posting or external receipt upload. Native install/performance pending Redmi connection.

Final evidence:14/14 focused motion/initial-value/delay tests passed in one clean final batch, plus6 compact modal and12 dropdown regressions with passing evidence.32 unique cases; earlier interrupted pre-modal click and one motion-completion poll timeout are retained in the receipt, and the latter passed unchanged in isolation. This is not a claim of a single clean32-case run. Outgoing200ms and exact incoming600ms keyframes verified; unchanged fields/source label/name/Bill checks passed. Web TypeScript/build, cap sync, Gradle passed; all 163 embedded APK assets match dist. Nine preserved source/test hashes verified. Redmi absent; installation pending. Localhost HEAD200.
