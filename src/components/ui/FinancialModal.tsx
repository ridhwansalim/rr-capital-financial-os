import { createContext, useContext, useId, useLayoutEffect, useRef, type ReactNode, type Ref } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import ModalSelectionMotion from './ModalSelectionMotion'
import ModalChangeText from './ModalChangeText'
import './financial-modal.css'

const ModalLayer = createContext(200)
const openDialogs: HTMLElement[] = []
let originalBodyOverflow = ''

/** Shared, viewport-contained shell. Forms own their body/footer and close guards. */
export default function FinancialModal({ title, description, eyebrow = 'RR Capital', onClose, closeLabel = 'Close', busy = false, className = '', children, dialogRef, motionKey = '' }: {
  title: string; description?: ReactNode; eyebrow?: string; onClose: () => void;
  closeLabel?: string; busy?: boolean; className?: string; children: ReactNode; dialogRef?: Ref<HTMLElement>; motionKey?:string;
}) {
  const id = useId()
  const layer = useContext(ModalLayer)
  const panel = useRef<HTMLElement>(null)
  const overlay = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  const blocked = useRef(busy)
  useLayoutEffect(() => { close.current = onClose; blocked.current = busy }, [onClose, busy])
  useLayoutEffect(() => {
    const element = panel.current!
    const previous = document.activeElement as HTMLElement | null
    if (!openDialogs.length) { originalBodyOverflow = document.body.style.overflow; document.body.style.overflow = 'hidden' }
    openDialogs.push(element)
    element.focus({ preventScroll: true })
    const fitViewport = () => {
      const viewport = window.visualViewport
      overlay.current?.style.setProperty('--fm-height', `${viewport?.height ?? window.innerHeight}px`)
      overlay.current?.style.setProperty('--fm-top', `${viewport?.offsetTop ?? 0}px`)
    }
    fitViewport()
    window.visualViewport?.addEventListener('resize', fitViewport)
    window.visualViewport?.addEventListener('scroll', fitViewport)
    const keydown = (event: KeyboardEvent) => {
      if (openDialogs[openDialogs.length - 1] !== element || event.defaultPrevented) return
      if (event.key === 'Escape') {
        event.preventDefault(); event.stopPropagation()
        if (!blocked.current) close.current()
      }
      if (event.key !== 'Tab') return
      const focusable = Array.from(element.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], summary, [tabindex="0"]'))
        .filter(item => item.tabIndex >= 0 && item.getClientRects().length && !item.closest('[hidden], [inert]'))
      const first = focusable[0]; const last = focusable[focusable.length - 1]
      if (!first) { event.preventDefault(); element.focus(); return }
      if (event.shiftKey && (document.activeElement === first || document.activeElement === element || !element.contains(document.activeElement))) { event.preventDefault(); last?.focus() }
      else if (!event.shiftKey && (document.activeElement === last || !element.contains(document.activeElement))) { event.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', keydown)
    return () => {
      document.removeEventListener('keydown', keydown)
      window.visualViewport?.removeEventListener('resize', fitViewport)
      window.visualViewport?.removeEventListener('scroll', fitViewport)
      const index = openDialogs.indexOf(element)
      if (index >= 0) openDialogs.splice(index, 1)
      if (!openDialogs.length) document.body.style.overflow = originalBodyOverflow
      if (previous?.isConnected) previous.focus({ preventScroll: true })
    }
  }, [])
  return createPortal(<ModalLayer.Provider value={layer + 10}>
    <div ref={overlay} className="financial-modal-overlay" style={{ zIndex: layer }}>
      <section ref={element => { panel.current = element; if (typeof dialogRef === 'function') dialogRef(element); else if (dialogRef) dialogRef.current = element }} role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} aria-describedby={description ? `${id}-description` : undefined} tabIndex={-1} className={`financial-modal ${className}`}>
        <header className="fm-header">
          <div className="min-w-0"><p className="fm-eyebrow"><ModalChangeText text={eyebrow}/></p><h2 id={`${id}-title`}><ModalChangeText text={title}/></h2>{description && <p id={`${id}-description`} className="fm-description">{typeof description==='string'?<ModalChangeText text={description}/>:description}</p>}</div>
          <button type="button" className="fm-close" aria-label={closeLabel} onClick={onClose} disabled={busy}><X aria-hidden="true" size={18} /></button>
        </header>
        <ModalSelectionMotion selectionKey={motionKey}>{children}</ModalSelectionMotion>
      </section>
    </div>
  </ModalLayer.Provider>, document.body)
}
