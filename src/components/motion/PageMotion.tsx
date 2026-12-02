import { useLayoutEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { MOTION_EASING, HEADING_REVEAL_DURATION, headingRevealFrames } from '../../lib/motion'
import '../../styles/app-motion.css'

const cards = '.surface-panel, .ed-panel, .ed-networth, .ed-commitments, .visual-intelligence-card, .visual-intelligence-kpi, .ps-card, .ps-inbox, article, .rounded-2xl, .rounded-3xl'
const headings = 'h1, h2, h3, .ed-kicker, .app-page-header p'
const excluded = 'form, [role="dialog"], [aria-busy="true"], .app-loading-state, .app-transaction-overlay, .liquid-switcher, .app-modal-liquid-switcher, [data-rr-motion-number], .app-fab-actions, [data-rr-chart-owned]'

/** Animate actual elements once, without replacing text nodes React owns. */
export default function PageMotion() {
  const { pathname } = useLocation()
  useLayoutEffect(() => {
    const root = document.getElementById('root')
    if (!root) return
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    const seen = new WeakSet<Element>()
    const entered = new Set<string>()
    const signatures = new WeakMap<Element, string>()
    const pending = new Set<HTMLElement | SVGElement>()
    const animations = new Set<Animation>()
    let sequence = 0
    let disposed = false
    const animate = (element: HTMLElement | SVGElement) => {
      pending.delete(element)
      element.removeAttribute('data-rr-motion')
      const signature = signatures.get(element)
      if (signature) entered.add(signature)
      if (disposed || media.matches || !element.isConnected) return
      const delay = Math.min(sequence++, 6) * 28
      const style = getComputedStyle(element)
      let frames: Keyframe[] = [{ opacity: 0, translate: '0 8px' }, { opacity: style.opacity, translate: '0 0' }]
      let duration = 480
      if (element.matches(headings)) {
        frames = headingRevealFrames(style.opacity)
        duration = HEADING_REVEAL_DURATION
      } else if (element instanceof SVGCircleElement && style.fill === 'none' && style.stroke !== 'none') {
        const length = element.getTotalLength()
        frames = [{ strokeDashoffset: length }, { strokeDashoffset: style.strokeDashoffset }]
        duration = 1000
      } else if (element.matches('[data-rr-motion-progress]')) {
        element.style.transformOrigin = 'left center'
        frames = [{ scale: '0 1' }, { scale: '1 1' }]
        duration = 1000
      } else if (element instanceof SVGPathElement && style.fill === 'none' && style.stroke !== 'none') {
        const length = element.getTotalLength()
        frames = [{ strokeDasharray: `${length} ${length}`, strokeDashoffset: length }, { strokeDasharray: `${length} ${length}`, strokeDashoffset: 0 }]
        duration = 1000
      }
      const animation = element.animate(frames, { duration, delay, easing: MOTION_EASING, fill: 'backwards' })
      animations.add(animation)
      void animation.finished.catch(() => {}).finally(() => animations.delete(animation))
    }
    const observer = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) { observer?.unobserve(entry.target); animate(entry.target as HTMLElement | SVGElement) }
    }, { threshold: .04 }) : null
    const register = (element: HTMLElement | SVGElement) => {
      if (seen.has(element) || element.closest(excluded) || !element.closest('main, .app-auth-page')) return
      if (media.matches || typeof element.animate !== 'function') return
      if (element.getBoundingClientRect().width === 0) return
      seen.add(element)
      const label = element.matches(headings) ? element.textContent : element.querySelector('h1,h2,h3,p')?.textContent
      const entry = element.closest('[data-rr-motion-entry]')?.getAttribute('data-rr-motion-entry') || ''
      const signature = `${entry}:${element.tagName}:${element.getAttribute('class')}:${label || ''}:${element.getAttribute('d') || ''}:${element.dataset.rrMotionProgress ? element.getAttribute('style') : ''}:${Array.from(element.parentElement?.children || []).indexOf(element)}`
      signatures.set(element, signature)
      if (entered.has(signature)) return
      element.dataset.rrMotion = 'pending'
      pending.add(element)
      if (observer) observer.observe(element); else animate(element)
    }
    const scan = (node: ParentNode) => {
      const elements = new Set<Element>()
      if (node instanceof Element && node.matches(`${cards}, ${headings}`)) elements.add(node)
      node.querySelectorAll(`${cards}, ${headings}`).forEach(element => elements.add(element))
      node.querySelectorAll<HTMLElement>('[style*="width"][style*="%"], [role="progressbar"]').forEach(element => {
        if (element.closest('[data-rr-chart-owned]')) return
        if (element.matches('col, input, select, textarea, table') || element.closest('.liquid-switcher, .cash-flow-table, .dashboard-composition-wrap')) return
        if (element.getBoundingClientRect().height > 32) return
        element.dataset.rrMotionProgress = 'true'
        elements.add(element)
      })
      node.querySelectorAll<SVGElement>('svg').forEach(svg => {
        if (svg.closest('[data-rr-chart-owned]')) return
        const bounds = svg.getBoundingClientRect()
        if (bounds.width >= 100 && bounds.height >= 60) svg.querySelectorAll('path, circle, rect').forEach(element => elements.add(element))
      })
      elements.forEach(element => register(element as HTMLElement | SVGElement))
    }
    scan(root)
    const mutations = new MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes) if (node instanceof Element) scan(node)
    })
    mutations.observe(root, { childList: true, subtree: true })
    const onReducedMotion = () => {
      if (!media.matches) return
      pending.forEach(element => element.removeAttribute('data-rr-motion'))
      pending.clear()
      animations.forEach(animation => animation.cancel())
    }
    media.addEventListener('change', onReducedMotion)
    return () => {
      disposed = true
      mutations.disconnect(); observer?.disconnect()
      media.removeEventListener('change', onReducedMotion)
      pending.forEach(element => element.removeAttribute('data-rr-motion'))
      animations.forEach(animation => animation.cancel())
    }
  }, [pathname])
  return null
}
