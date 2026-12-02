# Selective modal-motion rollout

The user approved P2P, Transaction and Split Bill previews, including the Transfer-entry size correction, then said good to the final Split preview. This rollout applies the existing approved exit200ms/reveal600ms model to remaining applicable modal selections. Unchanged content and typing stay still. No theme tokens, dependencies, schema or financial-posting handlers changed.

## Coverage

- Shared FinancialModal: selected AppSelect labels opt in by default; initial reads remain immediate. Dynamic title/eyebrow/description text uses leaf replacement. This covers Settle Debt, Chitti claim/payment month/account selectors, recurring installment payments, history and report dialogs without replaying static content.
- Add/Edit Account legacy portals: display-contents boundary stays inside existing dialog; header/form/footer IDs, financial handlers and scroll shell retained. Account type/sharing selected text, balance/limit labels, credit fields, joint co-owner sections, optional and ownership disclosures use shared text/presence. Direct grid layout and compact mobile field rules preserved; billing stays in its original desktop column.
- Recurring plan: Personal vs Proxy conditional person/principal/fee fields, personal Advanced section and changing submit label. Mode state updates immediately; exiting fields are inert/disabled.
- Transaction: Advanced and credit-help disclosures, inline Create Account/Back use the same outgoing-first content mechanism. Latest controlled draft is retained during exit; keyboard focus follows the incoming form when it was inside the outgoing region.
- Calendar: month/year captions reveal only when their displayed string changes. The single day grid retains outgoing React children while inert for200ms, then replaces/reveals incoming content. Header, toolbar, footer and unchanged caption stay still; DayPicker itself is not keyed/remounted. Date bounds and one final selection dispatch retained.
- Navigation customization: only changing explanation, counts and route-placement text; static route titles/icons stay still.
- Vault editor: selected icon/color labels opt in. The exclusion checkbox keeps its existing native feedback; it does not replace content, so the static explanation/form do not replay.

## Shared mechanics

ModalDisclosure retains native details/summary structure, with aria-expanded reflecting desired state immediately. The content exits inert/disabled before native details closes. Controlled closure, rapid reversal and reduced motion use the same completion path. ModalPresence never duplicates live controls or validation. ModalChangeContent freezes the latest visible children, not initial props; outgoing content is never a clone. Focus is preserved outside the changing region and restored to an equivalent/first incoming control if the old focused control disappears.

ModalSelectionMotion recognises both fm-body and legacy account-create-body. Presence-driven resizing is not simultaneously constrained by a second dialog-height animation, avoiding temporary scrolling. All motion remains explicit selection-driven; no global input mutation observer.

## Preservation and evidence

Restore originals and hashes: design-backups/before_modal_motion_rollout_20261031/manifest.json. Original checkpoints for earlier previews remain available. New helpers: ModalDisclosure.tsx, ModalChangeContent.tsx. Test/build/APK receipt: .qa-checkpoints/modal-motion-rollout-build-20261031.json.

Physical Redmi installation/performance review remains pending USB connection. No real account, transaction, split, settlement or receipt submission during QA. The overall tour and final completion-confirmation gate remain unfinished.

Initial editor hydration is explicitly unanimated until ledger checks finish; actual user selections then enable motion. Disclosure exits animate height/margins in flow, preventing an end-of-close snap, and callback cleanup also runs if reduced motion changes mid-exit. Outgoing whole-region content keeps the latest draft and recovers keyboard focus to the first incoming field. Calendar/inline whole-region height changes ease with the reveal.

## Final verification

59 targeted browser checks passed (39 motion/calendar/editor and 20 compact layout/account/savings/navigation). E2E types, npm run build, cap sync android and Gradle assembleDebug passed. All 165 dist files byte-match the APK; all 15 restore originals retain their hashes. APK SHA256: d0fa3948e0e8c7fcf232a0f2af0adf58c24925801a08cd5f1f0508f7412aa60e. ADB detects no device, so installation/native review are pending. Localhost5173 returned HTTP200.
