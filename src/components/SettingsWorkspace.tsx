import { searchSettings, settingsHashTarget, type SettingsCategory } from '../lib/settingsSearch'
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import { ArrowLeft, ArrowRight, User, Palette, Lock, LayoutGrid, Bot, Download, Search } from 'lucide-react'
import { Capacitor } from '@capacitor/core'
import PageHeaderControls from './PageHeaderControls'
import LiquidGlassSwitcher from './ui/LiquidGlassSwitcher'
import { liquidGlassItemProps } from './ui/liquidGlassSwitcherItem'
import '../styles/settings-workspace.css'

const categories = [
  { id: 'profile', title: 'Profile', description: 'Your name and identity', icon: User },
  { id: 'appearance', title: 'Appearance & Navigation', description: 'Theme, icon and shortcuts', icon: Palette },
  { id: 'security', title: 'Security', description: 'PIN, biometrics and Auto-Lock', icon: Lock },
  { id: 'features', title: 'Features', description: 'Optional tools and guided tips', icon: LayoutGrid },
  { id: 'integrations', title: 'Integrations & Capture', description: 'AI, Telegram and Android capture', icon: Bot },
  { id: 'updates', title: 'Updates', description: 'App version and release notes', icon: Download },
] as const
export type { SettingsCategory } from '../lib/settingsSearch'

// Search only public descriptions of controls, never user-entered values or secrets.

function categoryFromLocation(search: string, hash: string): SettingsCategory | null {
  if (hash === '#bank-message-capture') return 'integrations'
  const params = new URLSearchParams(search)
  const key = params.get('section') || params.get('tab')
  if (key === 'navbar' || key === 'navigation') return 'appearance'
  if (key === 'modules') return 'features'
  return categories.find(category => category.id === key)?.id ?? null
}

const PanelContext = createContext<SettingsCategory | null>(null)
export function SettingsPanel({ category, children }: { category: SettingsCategory; children: ReactNode }) {
  const active = useContext(PanelContext)
  // Retain mounted controls and permission state; hidden panels cannot receive focus.
  return <div className="settings-category-panel" hidden={active !== category} data-settings-panel={category}>{children}</div>
}

export default function SettingsWorkspace({ query, onQueryChange, dirty, modalOpen, children }: {
  query: string; onQueryChange: (value: string) => void; dirty: boolean; modalOpen: boolean; children: ReactNode
}) {
  const location = useLocation(), navigate = useNavigate()
  const navigationType = useNavigationType()
  const [desktop, setDesktop] = useState(() => window.matchMedia('(min-width: 1100px)').matches)
  const [focusTarget, setFocusTarget] = useState<{ id: string; category: SettingsCategory | null; navigationKey?: string } | null>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const backToken = useRef('')
  const backArmed = useRef(false)
  const selected = categoryFromLocation(location.search, location.hash)
  const active = selected ?? (desktop ? 'profile' : null)
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const searching = terms.length > 0
  const matches = searchSettings(query, Capacitor.isNativePlatform())

  useEffect(() => {
    const media = window.matchMedia('(min-width: 1100px)')
    const update = () => setDesktop(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])

  function openCategory(category: SettingsCategory | null, target?: string) {
    onQueryChange('')
    const params = new URLSearchParams(location.search)
    params.delete('tab'); params.delete('section')
    if (category) params.set('section', category)
    navigate({ pathname: '/settings', search: params.size ? `?${params}` : '', hash: '' }, { replace: true })
    setFocusTarget({ id: target || (category ? `settings-${category}` : 'settings-category-index'), category, navigationKey: window.history.state?.key })
  }

  // Router can commit the popped URL before window listeners run. Back decisions
  // must use the category the user was viewing, rather than that popped URL.
  const lastIntent = useRef({ selected, href: `${location.pathname}${location.search}${location.hash}` })
  const backState = useRef({ desktop, selected, dirty, modalOpen, openCategory, navigate, href: `${location.pathname}${location.search}${location.hash}` })
  useLayoutEffect(() => {
    if (navigationType !== 'POP') lastIntent.current = { selected, href: `${location.pathname}${location.search}${location.hash}` }
    backState.current = { desktop, selected: lastIntent.current.selected, dirty, modalOpen, openCategory, navigate, href: lastIntent.current.href }
  })

  useEffect(() => {
    let disposed = false, installed = false, leaving = false
    const token = crypto.randomUUID()
    backToken.current = token
    const arm = () => { window.history.pushState({ ...window.history.state, rrSettings: token }, '', window.location.href); backArmed.current = true }
    const handleBack = (event: PopStateEvent) => {
      const current = backState.current
      // The existing modal owns its own history entry and must handle Back first.
      if (current.modalOpen || leaving || window.history.state?.rrSettings === token) return
      event.stopImmediatePropagation()
      if (!current.desktop && current.selected) {
        current.openCategory(null)
        arm()
      } else if (current.dirty && !window.confirm('You have unsaved settings. Leave and discard them?')) {
        current.navigate(current.href, { replace: true })
        arm()
      } else {
        leaving = true
        window.history.back()
      }
    }
    // One sentinel per Settings visit; rearm after every consumed Back, including
    // repeated dirty category/index cycles. Category changes never add entries.
    queueMicrotask(() => {
      if (disposed) return
      arm(); window.addEventListener('popstate', handleBack, true); installed = true
    })
    return () => { disposed = true; backArmed.current = false; if (installed) window.removeEventListener('popstate', handleBack, true) }
  }, [])

  useEffect(() => {
    // React Router replaces its state object on category URL edits. Preserve the
    // owner marker so closing a modal via Done is distinguishable from page Back.
    if (navigationType !== 'POP' && backArmed.current && !window.history.state?.rrDialog) window.history.replaceState({ ...window.history.state, rrSettings: backToken.current }, '', window.location.href)
  }, [location.key, navigationType])

  useEffect(() => {
    const reveal = (event: Event) => {
      const detail = (event as CustomEvent<{category: SettingsCategory; target: string}>).detail
      if (detail && categories.some(category => category.id === detail.category)) backState.current.openCategory(detail.category, detail.target)
    }
    window.addEventListener('rr:settings-focus', reveal)
    return () => window.removeEventListener('rr:settings-focus', reveal)
  }, [])

  useEffect(() => {
    if (searching) return
    const pendingFocus = focusTarget?.category === selected && focusTarget?.navigationKey === location.key ? focusTarget : null
    const hashTarget = settingsHashTarget(location.hash, selected, Capacitor.isNativePlatform())
    const key = hashTarget || pendingFocus?.id || (selected ? selected === 'updates' ? 'app-updates' : `settings-${selected}` : '')
    if (!key) return
    const frame = requestAnimationFrame(() => {
      const target = document.getElementById(key) || bodyRef.current
      if (!target || target.closest('[hidden]')) return
      const top = target.getBoundingClientRect().top
      if (top < 90 || top > innerHeight - 120) target.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
      if (!pendingFocus) target.classList.add('settings-anchor-target-pulse', ...(key === 'app-updates' ? ['settings-updates-target-pulse'] : []))
      if (pendingFocus || hashTarget || selected) {
        const control = target.matches('input,button,select,textarea') ? target : null
        if (control) (control as HTMLElement).focus({ preventScroll: true })
        else { target.tabIndex = -1; target.focus({ preventScroll: true }) }
      }
    })
    // Panels above a linked section load later and push it down, so keep it in view until they settle or the user takes over.
    const keepInView = new ResizeObserver(() => {
      const target = document.getElementById(key)
      if (!target || target.closest('[hidden]')) return
      const top = target.getBoundingClientRect().top
      if (top < 0 || top > 140) target.scrollIntoView({ block: 'start', behavior: 'instant' })
    })
    if (hashTarget && bodyRef.current) keepInView.observe(bodyRef.current)
    const release = () => keepInView.disconnect()
    const userInput = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const
    userInput.forEach(name => window.addEventListener(name, release, { passive: true }))
    const settled = setTimeout(release, 5000)
    const timer = setTimeout(() => document.querySelectorAll('.settings-anchor-target-pulse').forEach(element => element.classList.remove('settings-anchor-target-pulse','settings-updates-target-pulse')), 2100)
    return () => {
      cancelAnimationFrame(frame); clearTimeout(timer); clearTimeout(settled); release()
      userInput.forEach(name => window.removeEventListener(name, release))
    }
  }, [focusTarget, selected, searching, location.hash, location.key])

  return <div className={`settings-workspace ${active ? 'has-detail' : ''} ${searching ? 'is-searching' : ''}`}>
    {desktop ? <PageHeaderControls>
      <LiquidGlassSwitcher as="nav" activeKey={active || 'profile'} label="Settings categories" className="settings-desktop-switcher">
        {categories.map(category => <button key={category.id} type="button" aria-current={!searching && active === category.id ? 'page' : undefined} title={category.description} onClick={() => openCategory(category.id)} {...liquidGlassItemProps(category.id, !searching && active === category.id)}>
          <category.icon aria-hidden="true" /><span>{category.id === 'appearance' ? 'Appearance' : category.id === 'integrations' ? 'Integrations' : category.title}</span>
        </button>)}
      </LiquidGlassSwitcher>
    </PageHeaderControls> : <nav id="settings-category-index" className="settings-category-index" aria-label="Settings categories">
      <p className="settings-index-caption">Your preferences</p>
      {categories.map(category => <button key={category.id} type="button" aria-current={!searching && active === category.id ? 'page' : undefined} onClick={() => openCategory(category.id)}>
        <category.icon aria-hidden="true" /><span><strong>{category.title}</strong><small>{category.description}</small></span><ArrowRight className="settings-category-arrow" aria-hidden="true" />
      </button>)}
    </nav>}
    <div className="settings-workspace-content" ref={bodyRef}>
      {searching && <section className="settings-search-results surface-panel" aria-label="Settings search results">
        <div className="settings-search-heading"><Search aria-hidden="true" /><h2>{matches.length ? `${matches.length} matching settings` : 'No matching settings'}</h2></div>
        {matches.map(item => <button type="button" key={item.title} onClick={() => openCategory(item.category, item.target)}><span><strong>{item.title}</strong><small>{categories.find(category => category.id === item.category)?.title}</small></span><ArrowRight aria-hidden="true" /></button>)}
        {!matches.length && <p>{!Capacitor.isNativePlatform() && /sms|capture|parsing/.test(query.toLowerCase()) ? 'Bank message capture is available in the Android app.' : 'Try “PIN”, “theme”, “Telegram” or “updates”.'}</p>}
      </section>}
      <div hidden={searching || !active} className="settings-detail">
        <button type="button" className="settings-back" onClick={() => openCategory(null)}><ArrowLeft aria-hidden="true" />All settings</button>
        {location.hash === '#bank-message-capture' && !Capacitor.isNativePlatform() && <p role="status" className="settings-scope">Bank message capture is available in the Android app.</p>}
        <PanelContext value={active}>{children}</PanelContext>
      </div>
    </div>
  </div>
}
