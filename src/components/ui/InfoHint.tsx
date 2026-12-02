import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import * as Popover from '@radix-ui/react-popover'
import { Info } from 'lucide-react'
import './info-hint.css'

export default function InfoHint({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const keepOpen = () => { clearTimeout(timer.current) }
  const leave = () => { keepOpen(); timer.current = setTimeout(() => setOpen(false), 180) }
  useEffect(() => () => clearTimeout(timer.current), [])
  return <Popover.Root open={open} onOpenChange={setOpen}>
    <Popover.Trigger asChild>
      <button type="button" aria-label={label} aria-describedby={open ? id : undefined} className="info-hint-button"
        onPointerEnter={event => { if (event.pointerType === 'mouse') { keepOpen(); setOpen(true) } }}
        onPointerLeave={event => { if (event.pointerType === 'mouse') leave() }}>
        <Info size={16} aria-hidden="true" />
      </button>
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Content id={id} role="tooltip" sideOffset={8} collisionPadding={16} align="end" className="info-hint-panel"
        onPointerEnter={keepOpen} onPointerLeave={leave}
        onOpenAutoFocus={event => event.preventDefault()} onCloseAutoFocus={event => event.preventDefault()}
        onEscapeKeyDown={event => { event.preventDefault(); event.stopPropagation(); setOpen(false) }}>
        {children}
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>
}
