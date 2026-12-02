import { prefersReducedMotion, revealGeometry } from './motion.ts'

export type ThemeRevealOptions = { origin?: HTMLElement; animate?: boolean }
type TransitionHandle = { ready: Promise<void>; finished: Promise<void>; skipTransition: () => void }

/** Latest user choice wins, even when the previous snapshot callback is pending. */
export function createThemeReveal() {
  let generation = 0
  let active: TransitionHandle | null = null
  let animation: Animation | null = null
  let latestApply: (() => void) | null = null
  const cleanup = () => document.documentElement.classList.remove('rr-theme-revealing')
  const stop = () => {
    generation += 1
    active?.skipTransition()
    animation?.cancel()
    active = null
    animation = null
    cleanup()
  }
  return {
    cancel(applyLatest = false) { stop(); if (applyLatest) latestApply?.() },
    async run(apply: () => void, options: ThemeRevealOptions = {}) {
      latestApply = apply
      const doc = document as unknown as { startViewTransition?: (callback: () => void) => TransitionHandle }
      const hadActive = Boolean(active)
      stop()
      const token = generation
      if (hadActive || !options.origin || options.animate === false || prefersReducedMotion() || !doc.startViewTransition) {
        apply()
        return
      }
      const bounds = options.origin.getBoundingClientRect()
      const { x, y, radius } = revealGeometry(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2, innerWidth, innerHeight)
      const root = document.documentElement
      root.classList.add('rr-theme-revealing')
      try {
        const transition = doc.startViewTransition(() => { if (token === generation) apply() })
        active = transition
        await transition.ready
        if (token !== generation) return
        animation = root.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] }, {
          duration: 650, easing: 'cubic-bezier(.65,0,.35,1)', pseudoElement: '::view-transition-new(root)', fill: 'both',
        })
        await animation.finished
        await transition.finished
      } catch {
        if (token === generation) { active?.skipTransition(); apply() }
      } finally {
        if (token === generation) { active = null; animation = null; cleanup() }
      }
    },
  }
}
