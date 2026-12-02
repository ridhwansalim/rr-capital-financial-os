import type { Chart, Plugin } from 'chart.js'
import { easeOutValue, prefersReducedMotion } from './motion.ts'

type Entry = { start: number; duration: number; clipped: boolean; observer: IntersectionObserver | null; cleanup: () => void }
const entries = new WeakMap<Chart, Entry>()
export function chartEntranceProgress(chart: Chart) {
  const entry = entries.get(chart)
  if (!entry || prefersReducedMotion()) return 1
  return easeOutValue((performance.now() - entry.start) / entry.duration, 4)
}

/** Chart-native fill/rotation/growth, deferred to the canvas's first visibility. */
export const chartEntranceMotion: Plugin = {
  id: 'rr-entrance-motion',
  afterInit(chart) {
    const options = chart.config.options!
    const original = options.animation
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    const duration = typeof original === 'object' && typeof original.duration === 'number' ? original.duration : 750
    const entry: Entry = { start: -Infinity, duration, clipped: false, observer: null, cleanup: () => {} }
    entries.set(chart, entry)
    if (media.matches || original === false) { options.animation = false; return }
    if (typeof IntersectionObserver !== 'function') { entry.start = performance.now(); return }
    options.animation = false
    const observer = new IntersectionObserver(records => {
      if (!records.some(record => record.isIntersecting)) return
      observer.disconnect()
      entry.start = performance.now()
      chart.canvas.dataset.rrChartMotion = 'entered'
      options.animation = media.matches ? false : (original || { duration: 750, easing: 'easeOutQuart' })
      chart.reset()
      chart.update()
    }, { threshold: .04 })
    entry.observer = observer
    chart.canvas.dataset.rrChartMotion = 'waiting'
    observer.observe(chart.canvas)
    const onPreference = () => {
      if (!media.matches) return
      observer.disconnect()
      entry.start = -Infinity
      chart.stop()
      options.animation = false
      chart.update('none')
    }
    media.addEventListener('change', onPreference)
    entry.cleanup = () => media.removeEventListener('change', onPreference)
  },
  beforeDatasetsDraw(chart) {
    const entry = entries.get(chart)
    if (!entry || !('type' in chart.config) || chart.config.type !== 'line' || !chart.chartArea) return
    const progress = Math.min(1, Math.max(0, (performance.now() - entry.start) / entry.duration))
    if (progress >= 1) return
    const { left, top, width, height } = chart.chartArea
    chart.ctx.save()
    chart.ctx.beginPath()
    chart.ctx.rect(left - 4, top - 8, (width + 8) * progress, height + 16)
    chart.ctx.clip()
    entry.clipped = true
  },
  afterDatasetsDraw(chart) {
    const entry = entries.get(chart)
    if (entry?.clipped) { chart.ctx.restore(); entry.clipped = false }
  },
  afterDestroy(chart) {
    const entry = entries.get(chart)
    entry?.observer?.disconnect()
    entry?.cleanup()
    entries.delete(chart)
  },
}

/** Ignore fresh object/function identities from KPI animation and periodic refreshes. */
export function equalChartMotionProps(previous: unknown, next: unknown) {
  const serialize = (value: unknown) => JSON.stringify(value, (_key, item) => typeof item === 'function' ? item.toString() : item)
  return serialize(previous) === serialize(next)
}
