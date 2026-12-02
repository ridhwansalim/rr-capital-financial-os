export const MOTION_EASING = 'cubic-bezier(.22, 1, .36, 1)'
export const HEADING_REVEAL_DURATION = 600
export function headingRevealFrames(opacity: string | number = 1): Keyframe[] {
  return [{ opacity: 0, clipPath: 'inset(0 100% 0 0)' }, { opacity, clipPath: 'inset(0 0% 0 0)' }]
}
export const COUNTER_DURATION = 1200
let numericRoute = ''
const enteredValues = new Set<string>()
function routeValues() {
  const path = typeof location === 'undefined' ? '' : location.pathname
  if (path !== numericRoute) { numericRoute = path; enteredValues.clear() }
  return enteredValues
}
export function hasEnteredNumber(key: string) { return routeValues().has(key) }
export function rememberEnteredNumber(key: string) {
  const values = routeValues()
  if (values.size > 4096) values.delete(values.values().next().value!)
  values.add(key)
}
export function prefersReducedMotion() {
  return typeof window === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches
}
export function easeOutValue(progress: number, power = 5) {
  const t = Math.max(0, Math.min(1, progress))
  return t === 1 ? 1 : 1 - Math.pow(1 - t, power)
}
export function revealGeometry(x: number, y: number, width: number, height: number) {
  const originX = Math.max(0, Math.min(width, x))
  const originY = Math.max(0, Math.min(height, y))
  return { x: originX, y: originY, radius: Math.hypot(Math.max(originX, width - originX), Math.max(originY, height - originY)) }
}
