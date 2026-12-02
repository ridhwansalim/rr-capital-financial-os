import { useLayoutEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/** Pages own their controls; the desktop shell provides their shared location. */
export default function PageHeaderControls({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<HTMLElement | null>(null)
  useLayoutEffect(() => {
    const media = window.matchMedia('(min-width: 768px)')
    const update = () => setTarget(media.matches ? document.getElementById('workspace-page-controls') : null)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  return target ? createPortal(children, target) : <>{children}</>
}
