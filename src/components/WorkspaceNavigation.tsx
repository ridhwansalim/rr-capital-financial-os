import { useEffect, useLayoutEffect, useRef, type ReactNode, type MouseEvent } from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { LayoutGrid, PanelLeftClose, PanelLeftOpen, SlidersHorizontal, X } from 'lucide-react'
import { NAVIGATION_GROUPS, navigationRoutes } from '../lib/workspaceNavigation'
import type { FeatureFlags } from '../lib/optionalFeatures'
import type { RouteDefinition } from '../lib/routeRegistry'

interface Props {
  open: boolean
  onOpen: () => void
  onClose: () => void
  onToggle: () => void
  onSearch: () => void
  collapsed: boolean
  desktopPins: string[]
  drawerPins: string[]
  isMobile: boolean
  flags: FeatureFlags
  activePath: string
  brand: ReactNode
  prefetch: (path: string) => void
  pendingCount: number
}

export default function WorkspaceNavigation({ open, onOpen, onClose, onToggle, onSearch, collapsed, desktopPins, drawerPins, isMobile, flags, activePath, brand, prefetch, pendingCount }: Props) {
  const routes = navigationRoutes(flags)
  const byPath = new Map(routes.map(route => [route.path, route]))
  const pinsFor = (pins: string[]) => ['/', ...pins].filter((path, i, paths) => paths.indexOf(path) === i).map(path => byPath.get(path)).filter((route): route is RouteDefinition => Boolean(route))
  const quick = pinsFor(desktopPins)
  const drawerQuick = pinsFor(drawerPins)
  const pinned = new Set(quick.map(route => route.path))
  const drawerPinned = new Set(isMobile ? [] : drawerQuick.map(route => route.path))
  const omittedFromDrawer = new Set(['/notifications', ...(isMobile ? ['/', '/settings', ...drawerPins] : [])])
  const drawerLabel = isMobile ? 'More pages' : 'All pages'
  const capKey = activePath + routes.map(route=>route.path).join('|') + desktopPins.join('|') + drawerPins.join('|')
  const sidebarCapRef = useVerticalCap(capKey)
  const drawerCapRef = useVerticalCap(capKey + open + isMobile)
  const dialogRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  const pendingPath = useRef<string | null>(null)
  const pendingAction = useRef<(() => void) | null>(null)
  const historyToken = useRef<string | null>(null)
  const navigate = useNavigate()
  const location = useLocation()
  closeRef.current = onClose

  // Match the app's tokenized dialog history, consuming Back before page-level
  // dirty-form handlers. Route selection waits for this duplicate entry to pop.
  useEffect(() => {
    if (!open) return
    const token = `rr-navigation-${crypto.randomUUID()}`
    let cancelled = false
    let installed = false
    let popped = false
    const closeFromBack = (event: PopStateEvent) => {
      event.stopImmediatePropagation()
      popped = true
      historyToken.current = null
      const destination = pendingPath.current
      pendingPath.current = null
      const action = pendingAction.current
      pendingAction.current = null
      closeRef.current()
      if (action) queueMicrotask(action)
      if (destination) queueMicrotask(() => {
        navigate(destination)
        requestAnimationFrame(() => {
          const heading = document.querySelector<HTMLElement>('main h1')
          if (heading) { heading.setAttribute('tabindex', '-1'); heading.focus({ preventScroll: true }) }
        })
      })
    }
    queueMicrotask(() => {
      if (cancelled) return
      historyToken.current = token
      window.history.pushState({ ...window.history.state, rrDialog: token }, '', window.location.href)
      window.addEventListener('popstate', closeFromBack, true)
      installed = true
    })
    return () => {
      cancelled = true
      if (installed) window.removeEventListener('popstate', closeFromBack, true)
      if (!popped && window.history.state?.rrDialog === token) window.history.back()
      historyToken.current = null
    }
  }, [open, navigate])

  const dismiss = () => {
    if (historyToken.current && window.history.state?.rrDialog === historyToken.current) window.history.back()
    else onClose()
  }
  const selectRoute = (event: MouseEvent<HTMLAnchorElement>, path: string) => {
    if (!open || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    if (`${location.pathname}${location.search}${location.hash}` !== path) pendingPath.current = path
    dismiss()
  }

  useEffect(() => {
    if (!open) return
    const background = [...document.body.children].filter((element): element is HTMLElement => element instanceof HTMLElement && !element.contains(dialogRef.current))
    const previousInert = background.map(element => ({ element, inert: element.inert }))
    const priorFocus = document.activeElement as HTMLElement | null
    const oldOverflow = document.body.style.overflow
    const oldPadding = document.body.style.paddingRight
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth
    const padding = parseFloat(getComputedStyle(document.body).paddingRight) || 0
    document.body.style.paddingRight = `${padding + scrollbarWidth}px`
    document.body.style.overflow = 'hidden'
    for (const element of background) element.inert = true
    dialogRef.current?.querySelector<HTMLElement>('button')?.focus()
    const onKeys = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); event.stopImmediatePropagation(); pendingAction.current = onSearch; dismiss(); return }
      if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); dismiss(); return }
      if (event.key !== 'Tab') return
      const items = [...(dialogRef.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled])') ?? [])].filter(el => el.getClientRects().length > 0)
      const first = items[0], last = items[items.length - 1]
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
    }
    document.addEventListener('keydown', onKeys, true)
    return () => {
      document.removeEventListener('keydown', onKeys, true)
      for (const { element, inert } of previousInert) element.inert = inert
      document.body.style.overflow = oldOverflow
      document.body.style.paddingRight = oldPadding
      priorFocus?.focus({ preventScroll: true })
    }
  }, [open])

  const routeLink = (route: RouteDefinition, drawer = false) => <Link key={route.path} to={route.path} aria-label={route.title} aria-current={activePath === route.path ? 'page' : undefined} title={route.title} onPointerEnter={() => prefetch(route.path)} onFocus={() => prefetch(route.path)} onClick={event => drawer && selectRoute(event, route.path)} className="workspace-nav-link">
    <route.icon aria-hidden="true" className="workspace-nav-icon" /><span className="workspace-nav-label">{route.title}</span>{route.path === '/offline' && pendingCount > 0 && <span className="workspace-nav-count">{pendingCount > 99 ? '99+' : pendingCount}</span>}
  </Link>
  const groups = (drawer = false) => NAVIGATION_GROUPS.map(group => {
    const entries = group.paths.map(path => byPath.get(path)).filter((route): route is RouteDefinition => Boolean(route) && !(drawer ? drawerPinned : pinned).has(route!.path) && (!drawer || !omittedFromDrawer.has(route!.path)) && (drawer || !['/adviser', '/settings', '/offline', '/notifications'].includes(route!.path)))
    return entries.length > 0 && <section key={group.title} className="workspace-nav-group" aria-label={group.title}><h2>{group.title}</h2>{entries.map(route => routeLink(route, drawer))}</section>
  })
  const quickLinks = (drawer = false) => <section className="workspace-nav-group workspace-nav-quick" aria-label="Quick access"><h2>Quick access</h2>{(drawer ? drawerQuick : quick).map(route => routeLink(route, drawer))}</section>

  return <>
    <aside className="workspace-sidebar" aria-label="Workspace sidebar">
      <div className="workspace-sidebar-brand">{brand}<button className="workspace-sidebar-collapse" type="button" onClick={onToggle} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}><PanelLeftClose className="h-4 w-4" /></button></div>
      <nav ref={sidebarCapRef} aria-label="Primary navigation" className="workspace-sidebar-body workspace-liquid-nav"><span className="workspace-liquid-cap" aria-hidden="true" /><div className="workspace-sidebar-scroll">
        {quickLinks()}
        {!pinned.has('/adviser') && byPath.get('/adviser') && <section className="workspace-nav-group workspace-nav-adviser" aria-label="Financial planning"><h2>Planning</h2>{routeLink(byPath.get('/adviser')!)}</section>}
        <button type="button" className="workspace-nav-link workspace-all-pages" aria-label="Open all pages" onClick={onOpen} aria-haspopup="dialog" aria-expanded={open} aria-controls="workspace-navigation-drawer" title="All pages"><LayoutGrid className="workspace-nav-icon" /><span className="workspace-nav-label">All pages</span></button>
        <div className="workspace-sidebar-groups">{groups()}</div>
      </div>
      <div className="workspace-sidebar-footer">
        {!pinned.has('/offline') && byPath.get('/offline') && routeLink(byPath.get('/offline')!)}
        {byPath.get('/settings') && routeLink(byPath.get('/settings')!)}
        <button type="button" className="workspace-nav-link workspace-rail-expand" onClick={onToggle} aria-label="Expand sidebar" title="Expand sidebar"><PanelLeftOpen className="workspace-nav-icon" /><span className="workspace-nav-label">Expand</span></button>
      </div></nav>
    </aside>
    {open && createPortal(<div className="workspace-drawer-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) dismiss() }}>
      <div ref={dialogRef} id="workspace-navigation-drawer" className="workspace-drawer" role="dialog" aria-modal="true" aria-labelledby="workspace-navigation-title">
        <header><div><span className="workspace-drawer-eyebrow">RR CAPITAL</span><h2 id="workspace-navigation-title">{drawerLabel}</h2></div><button type="button" onClick={dismiss} className="app-header-icon" aria-label={isMobile ? 'Close more pages' : 'Close all pages'}><X className="h-4 w-4" /></button></header>
        <nav ref={drawerCapRef} aria-label={drawerLabel} className="workspace-drawer-scroll workspace-liquid-nav"><span className="workspace-liquid-cap" aria-hidden="true" />{!isMobile && quickLinks(true)}{groups(true)}</nav>
        <footer><Link to="/settings?section=navbar" onClick={event => selectRoute(event, '/settings?section=navbar')} className="workspace-nav-link"><SlidersHorizontal className="workspace-nav-icon" /><span>Customize shortcuts</span></Link></footer>
      </div>
    </div>, document.body)}
  </>
}

function useVerticalCap(key: string) {
  const ref = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const root = ref.current
    if (!root) return
    let frame = 0, cancelled = false
    const measure = () => {
      const active = root.querySelector<HTMLElement>('.workspace-nav-link[aria-current="page"]')
      if (!active) { root.dataset.capReady = 'false'; return }
      const box = active.getBoundingClientRect(), parent = root.getBoundingClientRect()
      const scroll = active.closest<HTMLElement>('.workspace-sidebar-scroll, .workspace-drawer-scroll')
      const clip = scroll?.getBoundingClientRect()
      if (!box.width || !box.height || (clip && (box.bottom <= clip.top || box.top >= clip.bottom))) { root.dataset.capReady='false'; return }
      const top = clip ? Math.max(box.top, clip.top) : box.top
      const bottom = clip ? Math.min(box.bottom, clip.bottom) : box.bottom
      root.style.setProperty('--nav-cap-x', (box.left-parent.left+root.scrollLeft)+'px')
      root.style.setProperty('--nav-cap-y', (top-parent.top+root.scrollTop)+'px')
      root.style.setProperty('--nav-cap-w', box.width+'px')
      root.style.setProperty('--nav-cap-h', (bottom-top)+'px')
      root.dataset.capReady = 'true'
    }
    const schedule = () => { if(!frame) frame=requestAnimationFrame(()=>{frame=0;measure()}) }
    measure()
    const observer = new ResizeObserver(schedule)
    observer.observe(root)
    const active = root.querySelector<HTMLElement>('[aria-current="page"]')
    if(active) observer.observe(active)
    root.addEventListener('scroll', schedule, true)
    document.fonts.ready.then(()=>{if(!cancelled)schedule()})
    return () => { cancelled=true;observer.disconnect();root.removeEventListener('scroll',schedule,true);if(frame)cancelAnimationFrame(frame) }
  }, [key])
  return ref
}
