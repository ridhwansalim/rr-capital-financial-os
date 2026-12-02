import { useLayoutEffect, useRef, useState, type RefObject } from 'react'

/** Only this leaf rerenders while a composition changes. No global frame store. */
export function useChartMorphValues(target: number[], enter = false, node?: RefObject<HTMLElement | null>, keys?: string[]) {
  const signature = target.join(',')
  const keySignature = keys?.join('\u001f') || ''
  const latestKeys = useRef(keys || [])
  const [shown, setShown] = useState(() => enter ? target.map(() => 0) : target)
  const latest = useRef(shown)
  useLayoutEffect(() => {
    const end = signature ? signature.split(',').map(Number) : []
    const nextKeys = keySignature ? keySignature.split('\u001f') : []
    const start = end.map((_, i) => latest.current[nextKeys.length ? latestKeys.current.indexOf(nextKeys[i]) : i] || 0)
    latestKeys.current = nextKeys
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    let frame = 0, disposed = false
    let visibility: IntersectionObserver | undefined
    const finish = () => { if (disposed) return; cancelAnimationFrame(frame); visibility?.disconnect(); latest.current = end; setShown(end) }
    if (end.every((value, i) => value === start[i])) return
    if (media.matches || document.hidden) { finish(); return }
    latest.current = start
    setShown(start)
    const bounds = node?.current?.getBoundingClientRect()
    if (bounds && (bounds.bottom <= 0 || bounds.top >= innerHeight)) { finish(); return }
    if (node?.current && typeof IntersectionObserver !== 'undefined') {
      visibility = new IntersectionObserver(entries => { if (entries.some(entry => !entry.isIntersecting)) finish() })
      visibility.observe(node.current)
    }
    const began = performance.now()
    const tick = (now: number) => {
      if (disposed) return
      const t = Math.min(1, (now - began) / 750), eased = 1 - (1 - t) ** 4
      latest.current = end.map((value, i) => start[i] + (value - start[i]) * eased)
      setShown(latest.current)
      if (t < 1) frame = requestAnimationFrame(tick); else visibility?.disconnect()
    }
    const onHidden = () => { if (document.hidden) finish() }
    const onPreference = () => { if (media.matches) finish() }
    frame = requestAnimationFrame(tick)
    document.addEventListener('visibilitychange', onHidden)
    media.addEventListener('change', onPreference)
    return () => { disposed = true; cancelAnimationFrame(frame); visibility?.disconnect(); document.removeEventListener('visibilitychange', onHidden); media.removeEventListener('change', onPreference) }
  }, [signature, node, keySignature])
  return shown.length === target.length ? shown : target.map(() => 0)
}

