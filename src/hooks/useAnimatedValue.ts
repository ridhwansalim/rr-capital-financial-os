import { useContext, useEffect, useRef, useState } from 'react'
import { MotionEntryContext } from '../lib/motionEntry'
import { COUNTER_DURATION, easeOutValue, hasEnteredNumber, prefersReducedMotion, rememberEnteredNumber } from '../lib/motion'

/** Value changes morph from the current value; unrelated renders never restart it. */
export function useAnimatedValue(value: number, duration = COUNTER_DURATION, cacheKey = `value:${value}`, replayKey?: string | number) {
  const inheritedEntry = useContext(MotionEntryContext)
  const entry = replayKey ?? inheritedEntry
  const previousEntry = useRef(entry)
  const [shown, setShown] = useState(() => prefersReducedMotion() || !Number.isFinite(value) || hasEnteredNumber(`${entry}:${cacheKey}`) ? value : 0)
  const current = useRef(shown)
  useEffect(() => {
    let frame = 0
    const key = `${entry}:${cacheKey}`
    const replay = previousEntry.current !== entry
    previousEntry.current = entry
    const set = (next: number) => { current.current = next; setShown(next) }
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const finish = () => { cancelAnimationFrame(frame); set(value); rememberEnteredNumber(key) }
    if (media.matches || document.hidden || !Number.isFinite(value) || !Number.isFinite(current.current) || (!replay && current.current === value)) {
      finish()
      return
    }
    const from = replay ? 0 : current.current
    if (replay) set(0)
    const start = performance.now()
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration)
      set(t === 1 ? value : from + (value - from) * easeOutValue(t))
      if (t === 1) rememberEnteredNumber(key)
      if (t < 1) frame = requestAnimationFrame(tick)
    }
    const onPreference = () => { if (media.matches) finish() }
    const onVisibility = () => { if (document.hidden) finish() }
    media.addEventListener('change', onPreference)
    document.addEventListener('visibilitychange', onVisibility)
    frame = requestAnimationFrame(tick)
    return () => { cancelAnimationFrame(frame); media.removeEventListener('change', onPreference); document.removeEventListener('visibilitychange', onVisibility); rememberEnteredNumber(key) }
  }, [value, duration, entry])
  return shown
}
