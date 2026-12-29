/** Computed CSS colors fully describe the sample; reuse alpha/luminance conversion. */
export function cacheColorLuminance(read: (color: string) => number | null) {
  const cache = new Map<string, number | null>()
  return (color: string) => {
    if (cache.has(color)) return cache.get(color)!
    const result = read(color)
    if (cache.size >= 128) cache.delete(cache.keys().next().value!)
    cache.set(color, result)
    return result
  }
}

/** Coalesce scroll/resize bursts and sample the latest geometry at most every 50ms. */
export function createContrastScheduler(read: () => void, interval = 50) {
  let frame = 0, timer = 0, last = -Infinity, disposed = false
  const schedule = () => {
    if (disposed || frame || timer) return
    const queue = () => {
      timer = 0
      frame = requestAnimationFrame(() => {
        frame = 0
        if (disposed) return
        last = performance.now()
        read()
      })
    }
    const remaining = interval - (performance.now() - last)
    if (remaining > 0) timer = window.setTimeout(queue, remaining)
    else queue()
  }
  const themes = new MutationObserver(schedule)
  themes.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  // Data arrives after the first reading and changes what sits behind the controls without any scroll.
  const content = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule)
  content?.observe(document.body)
  return { schedule, dispose() { disposed = true; cancelAnimationFrame(frame); clearTimeout(timer); themes.disconnect(); content?.disconnect() } }
}
