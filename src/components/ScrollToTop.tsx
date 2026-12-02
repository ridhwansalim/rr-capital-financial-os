import { useLayoutEffect } from 'react'
import { useLocation } from 'react-router-dom'

export default function ScrollToTop() {
  const { pathname } = useLocation()

  useLayoutEffect(() => {
    const resetScrollPositions = () => {
      window.scrollTo(0, 0)

      const scrollTargets = new Set<HTMLElement>()
      const root = document.getElementById('root')
      if (root) scrollTargets.add(root)
      if (document.body) scrollTargets.add(document.body)
      if (document.documentElement) scrollTargets.add(document.documentElement)
      document.querySelectorAll<HTMLElement>('[data-main-scroll-container], .overflow-y-auto').forEach(element => {
        scrollTargets.add(element)
      })
      scrollTargets.forEach(element => {
        element.scrollTop = 0
        element.scrollLeft = 0
      })
    }

    resetScrollPositions()
    const frame = window.requestAnimationFrame(resetScrollPositions)
    return () => window.cancelAnimationFrame(frame)
  }, [pathname])

  return null
}
