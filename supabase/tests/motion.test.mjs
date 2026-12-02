import assert from 'node:assert/strict'
import { test } from 'node:test'
import { easeOutValue, revealGeometry } from '../../src/lib/motion.ts'
import { createThemeReveal } from '../../src/lib/themeReveal.ts'
import { equalChartMotionProps } from '../../src/lib/chartMotion.ts'

test('motion easing preserves exact endpoints, signs and a smooth decelerating tail', () => {
  assert.equal(easeOutValue(0), 0)
  assert.equal(easeOutValue(1), 1)
  assert.equal(easeOutValue(2), 1)
  for (const target of [-270661.85, 0, 21368.95, 1_000_000_000.01]) {
    assert.equal(target * easeOutValue(1), target)
    assert.ok(Math.abs(target * easeOutValue(.9)) <= Math.abs(target))
  }
  assert.ok(easeOutValue(.7) - easeOutValue(.6) > easeOutValue(.9) - easeOutValue(.8))
})

test('circular reveal covers every viewport corner from desktop and mobile controls', () => {
  for (const [width, height, x, y] of [[1440, 900, 1300, 70], [393, 852, 24, 700], [393, 852, -10, 900]]) {
    const circle = revealGeometry(x, y, width, height)
    for (const [cx, cy] of [[0, 0], [width, 0], [0, height], [width, height]]) {
      assert.ok(Math.hypot(cx - circle.x, cy - circle.y) <= circle.radius + .0001)
    }
  }
})

test('chart memoization ignores identities but respects data, theme and privacy changes', () => {
  const props = () => ({ data: { datasets: [{ data: [4, 8, 2] }] }, options: { animation: { duration: 750 }, label: value => String(value) }, 'data-rr-theme': 'light', 'data-rr-privacy': 'visible' })
  assert.equal(equalChartMotionProps(props(), props()), true)
  assert.equal(equalChartMotionProps(props(), { ...props(), 'data-rr-theme': 'dark' }), false)
  assert.equal(equalChartMotionProps(props(), { ...props(), 'data-rr-privacy': 'hidden' }), false)
  assert.equal(equalChartMotionProps(props(), { ...props(), data: { datasets: [{ data: [4, 9, 2] }] } }), false)
})

function environment({ reduced = false, supported = true, delayed = false, animateFails = false } = {}) {
  const classes = new Set(), callbacks = [], captures = []
  let skipped = 0
  const root = { classList: { add: value => classes.add(value), remove: value => classes.delete(value) },
    animate: (frames, options) => {
      if (animateFails) throw new Error('Unsupported pseudo-element animation')
      captures.push({ frames, options })
      return { finished: Promise.resolve(), cancel() {} }
    } }
  globalThis.window = { matchMedia: () => ({ matches: reduced }) }
  globalThis.innerWidth = 1440; globalThis.innerHeight = 900
  globalThis.document = { documentElement: root }
  if (supported) document.startViewTransition = callback => {
    let readyResolve, readyReject
    const ready = new Promise((resolve, reject) => { readyResolve = resolve; readyReject = reject })
    const execute = () => { callback(); readyResolve() }
    if (delayed) callbacks.push(execute); else queueMicrotask(execute)
    return { ready, finished: Promise.resolve(), skipTransition: () => { skipped += 1; readyReject(new Error('Skipped')) } }
  }
  const origin = { getBoundingClientRect: () => ({ left: 100, top: 50, width: 40, height: 40 }) }
  return { classes, callbacks, captures, origin, skipped: () => skipped }
}

test('theme reveal originates at the clicked control and releases its transition state', async () => {
  const env = environment(); let applied = 0
  await createThemeReveal().run(() => { applied += 1 }, { origin: env.origin })
  assert.equal(applied, 1)
  assert.equal(env.captures.length, 1)
  assert.equal(env.captures[0].options.pseudoElement, '::view-transition-new(root)')
  assert.match(env.captures[0].frames.clipPath[0], /120px 70px/)
  assert.equal(env.classes.size, 0)
})

test('theme switching falls back without snapshots for hydration, reduced motion and unsupported browsers', async () => {
  for (const options of [{ reduced: true }, { supported: false }, {}]) {
    const env = environment(options); let applied = 0
    await createThemeReveal().run(() => { applied += 1 }, Object.keys(options).length ? { origin: env.origin } : {})
    assert.equal(applied, 1)
    assert.equal(env.captures.length, 0)
    assert.equal(env.classes.size, 0)
  }
})

test('rapid theme toggles keep the latest choice when the old callback arrives late', async () => {
  const env = environment({ delayed: true }); const reveal = createThemeReveal(); let theme = 'light'
  const first = reveal.run(() => { theme = 'dark' }, { origin: env.origin })
  await reveal.run(() => { theme = 'light' }, { origin: env.origin })
  env.callbacks[0]()
  await first
  assert.equal(theme, 'light')
  assert.equal(env.skipped(), 1)
  assert.equal(env.classes.size, 0)
})

test('pseudo-element animation errors still apply the theme and clear the overlay', async () => {
  const env = environment({ animateFails: true }); let theme = 'light'
  await createThemeReveal().run(() => { theme = 'dark' }, { origin: env.origin })
  assert.equal(theme, 'dark')
  assert.equal(env.classes.size, 0)
})
