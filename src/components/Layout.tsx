import { cacheColorLuminance, createContrastScheduler } from '../lib/contrastPerformance'
import React, { lazy, Suspense, useState, useEffect, useRef, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { Plus, CreditCard, Users, Wallet, Settings, Bell, Wifi, WifiOff, Menu } from 'lucide-react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import type { TransactionDraft } from './TransactionModal'
import { useOptionalFeatures } from '../lib/optionalFeatures'
import PageGuidance from './PageGuidance'
import CreatorProfileDialog, { requestCreatorMotionPermission } from './CreatorProfileDialog'
import { supabase } from '../lib/supabase'
import { usePageOwnerId } from '../lib/pageData'
import LiquidGlassSwitcher from './ui/LiquidGlassSwitcher'
import { liquidGlassItemProps } from './ui/liquidGlassSwitcherItem'
import { findRoute } from '../lib/routeRegistry'
import { useWorkspaceLayout } from '../lib/workspaceLayout'
import { WorkspaceLayoutContext } from '../lib/workspaceLayoutContext'
import { DashboardInsightsContext, useDashboardInsights } from '../lib/dashboardInsights'
import WorkspaceNavigation from './WorkspaceNavigation'
import { navigationRoute } from '../lib/workspaceNavigation'
import '../styles/workspace-navigation.css'
import LiquidSearch, { LiquidSearchTrigger } from './LiquidSearch'
import { useParsedTransactionSuggestions } from '../lib/parsedTransactionSuggestions'
import { LAUNCHER_ICON_CHANGE_EVENT, LAUNCHER_ICON_PATHS, type LauncherIconId } from '../lib/nativeLauncherIcon'

// Entry forms are used only after an explicit add action; keep their code out of
// every page's initial mobile bundle.
const TransactionModal = lazy(() => import('./TransactionModal'))
const AddDebtModal = lazy(() => import('./AddDebtModal'))
const SplitExpenseModal = lazy(() => import('./SplitExpenseModal'))
const GroupedPaymentModal = lazy(() => import('./GroupedPaymentModal'))

const routePrefetchers: Record<string, () => Promise<unknown>> = {
  '/': () => import('../screens/Dashboard'), '/ledger': () => import('../screens/Ledger'), '/calendar': () => import('../screens/Calendar'),
  '/chittis': () => import('../screens/Chittis'), '/debts': () => import('../screens/Debts'), '/accounts': () => import('../screens/Accounts'), '/vaults': () => import('../screens/SavingsVaults'),
  '/contacts': () => import('../screens/Contacts'), '/offline': () => import('../screens/OfflineQueue'), '/reports': () => import('../screens/Reports'),
  '/financial-health': () => import('../screens/FinancialHealthScore'), '/budgets': () => import('../screens/Budgets'), '/savings-goals': () => import('../screens/SavingsGoals'),
  '/calculators': () => import('../screens/Calculators'), '/shopping-lists': () => import('../screens/ShoppingLists'), '/settings': () => import('../screens/Settings'), '/notifications': () => import('../screens/Notifications'),
}

function prefetchRoute(path: string) { void routePrefetchers[path]?.().catch(() => {}) }

export default function Layout({ children }: { children: React.ReactNode }) {
  const [isFabOpen, setIsFabOpen] = useState(false)
  const [navigationOpen, setNavigationOpen] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [isTxModalOpen, setIsTxModalOpen] = useState(false)
  const [isDebtModalOpen, setIsDebtModalOpen] = useState(false)
  const [isSplitModalOpen, setIsSplitModalOpen] = useState(false)
  const [isGroupedPaymentOpen, setIsGroupedPaymentOpen] = useState(false)
  const [sharedFile, setSharedFile] = useState<File | null>(null)
  const [isAboutOpen, setIsAboutOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [creatorMotionEnabled, setCreatorMotionEnabled] = useState(false)
  const [launcherIcon, setLauncherIcon] = useState<LauncherIconId>(() => {
    const saved = localStorage.getItem('rr-capital-app-icon')
    return saved === 'dark' || saved === 'cream' || saved === 'monochrome' ? saved : 'system'
  })
  const [transactionDraft, setTransactionDraft] = useState<TransactionDraft | null>(null)
  const modalHistoryRef = React.useRef(false)
  const desktopAddRef = useRef<HTMLDivElement>(null)
  const desktopFabRef = useRef<HTMLButtonElement>(null)
  const mobileNavRef = useRef<HTMLElement>(null)
  const [fabContrast, setFabContrast] = useState<'light-ink' | 'dark-ink'>('dark-ink')
  const [mobileNavContrast, setMobileNavContrast] = useState<'light-ink' | 'dark-ink'>('dark-ink')
  const mobileFabRef = useRef<HTMLButtonElement>(null)
  const mobileAddActionsRef = useRef<HTMLDivElement>(null)
  const authenticatedUserId = usePageOwnerId()
  const [pendingJointInviteCount, setPendingJointInviteCount] = useState(0)
  const location = useLocation()
  const navigate = useNavigate()
  const routeNotice = (location.state as { routeNotice?: string } | null)?.routeNotice || ''
  const { flags, loading: flagsLoading } = useOptionalFeatures()
  const dashboardInsights = useDashboardInsights(authenticatedUserId, flags, !flagsLoading)
  const notificationSummary = dashboardInsights
  const parsedSuggestions = useParsedTransactionSuggestions()
  const unreadCount = notificationSummary.pendingApprovalCount + notificationSummary.declinedRequestCount + notificationSummary.offline.failedCount + notificationSummary.alerts.filter(alert => alert.kind === 'account').length + pendingJointInviteCount + parsedSuggestions.items.length
  const pendingCount = notificationSummary.offlineCount
  const workspace = useWorkspaceLayout(authenticatedUserId, flags)
  const activeRoute = findRoute(location.pathname) || findRoute('/')!
  const { navbarRoutes, setPlacement, getPlacement } = workspace
  useEffect(() => {
    const nav = mobileNavRef.current
    if (!nav) return
    const luminance = (r: number, g: number, b: number) => {
      const linear = [r, g, b].map(value => {
        const channel = value / 255
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]
    }
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const context = canvas.getContext('2d', { willReadFrequently: true })
    const readBackground = cacheColorLuminance((color: string) => {
      if (!context || color === 'transparent') return null
      context.clearRect(0, 0, 1, 1)
      context.fillStyle = '#fff'
      context.fillRect(0, 0, 1, 1)
      context.fillStyle = color
      context.fillRect(0, 0, 1, 1)
      const overWhite = context.getImageData(0, 0, 1, 1).data
      context.clearRect(0, 0, 1, 1)
      context.fillStyle = '#000'
      context.fillRect(0, 0, 1, 1)
      context.fillStyle = color
      context.fillRect(0, 0, 1, 1)
      const overBlack = context.getImageData(0, 0, 1, 1).data
      const alpha = 1 - (overWhite[0] - overBlack[0]) / 255
      if (alpha < 0.08) return null
      const channels = [0, 1, 2].map(index => Math.max(0, Math.min(255, overBlack[index] / alpha)))
      return luminance(channels[0], channels[1], channels[2])
    })
    const contrastUnder = (element: HTMLElement, points: readonly (readonly [number, number])[], occluders: HTMLElement[] = [element]) => {
      const bounds = element.getBoundingClientRect()
      if (bounds.width < 1 || bounds.height < 1) return null
      const uniqueOccluders = [...new Set(occluders)]
      const previousPointerEvents = uniqueOccluders.map(occluder => occluder.style.pointerEvents)
      uniqueOccluders.forEach(occluder => { occluder.style.pointerEvents = 'none' })
      const samples = points.map(([x, y]) => {
        const stack = document.elementsFromPoint(
          Math.max(0, Math.min(window.innerWidth - 1, bounds.left + bounds.width * x)),
          Math.max(0, Math.min(window.innerHeight - 1, bounds.top + bounds.height * y))
        )
        for (const candidate of stack) {
          if (element.contains(candidate)) continue
          for (let node: Element | null = candidate; node; node = node.parentElement) {
            const sampled = readBackground(getComputedStyle(node).backgroundColor)
            if (sampled !== null) return sampled
          }
        }
        return readBackground(getComputedStyle(document.body).backgroundColor) ?? 0.5
      })
      uniqueOccluders.forEach((occluder, index) => { occluder.style.pointerEvents = previousPointerEvents[index] })
      return samples.reduce((sum, sample) => sum + sample, 0) / samples.length
    }
    const contrastScheduler = createContrastScheduler(() => {
        const navLuminance = contrastUnder(nav, [[0.12, 0.5], [0.32, 0.5], [0.68, 0.5], [0.88, 0.5]])
        if (navLuminance !== null) setMobileNavContrast(navLuminance < 0.48 ? 'light-ink' : 'dark-ink')
        for (const fab of [mobileFabRef.current, desktopFabRef.current]) {
          if (!fab) continue
          const behindFab = nav.contains(fab) ? [fab, nav] : [fab]
          const fabLuminance = contrastUnder(fab, [[0.5, 0.5]], behindFab)
          if (fabLuminance !== null) setFabContrast(fabLuminance < 0.48 ? 'light-ink' : 'dark-ink')
        }
      })
    const updateContrast = contrastScheduler.schedule
    updateContrast()
    window.addEventListener('scroll', updateContrast, { capture: true, passive: true })
    window.addEventListener('resize', updateContrast, { passive: true })
    return () => {
      window.removeEventListener('scroll', updateContrast, true)
      window.removeEventListener('resize', updateContrast)
      contrastScheduler.dispose()
    }
  }, [])
  useEffect(() => {
    const updateLauncherIcon = (event: Event) => {
      const icon = (event as CustomEvent<LauncherIconId>).detail
      if (icon === 'system' || icon === 'dark' || icon === 'cream' || icon === 'monochrome') setLauncherIcon(icon)
    }
    window.addEventListener(LAUNCHER_ICON_CHANGE_EVENT, updateLauncherIcon)
    return () => window.removeEventListener(LAUNCHER_ICON_CHANGE_EVENT, updateLauncherIcon)
  }, [])
  const activeNavigationKey = activeRoute.path
  const mobileDashboard = findRoute('/')!
  const mobileCustomRoutes = workspace.navbarLayout.mobileSelectedUrls.map(path => findRoute(path)).filter((route): route is NonNullable<typeof route> => Boolean(route) && (!route!.optionalFeature || Boolean(flags[route!.optionalFeature])))
  const MobileDashboardIcon = mobileDashboard.icon
  const MobileFirstIcon = mobileCustomRoutes[0]?.icon
  const MobileSecondIcon = mobileCustomRoutes[1]?.icon
  const MobileThirdIcon = mobileCustomRoutes[2]?.icon
  const settingsIsActive = location.pathname === '/settings'
  const closeAbout = useCallback(() => setIsAboutOpen(false), [])
  const requestCreatorMotion = useCallback(() => {
    void requestCreatorMotionPermission().then(setCreatorMotionEnabled)
  }, [])
  const openAbout = useCallback(() => {
    // Invoke the iOS permission API synchronously from the logo tap gesture.
    requestCreatorMotion()
    setIsAboutOpen(true)
  }, [requestCreatorMotion])
  const openTransaction = () => { setIsTxModalOpen(true); setIsFabOpen(false) }
  const openDebt = () => { setIsDebtModalOpen(true); setIsFabOpen(false) }
  const openSplit = () => { setIsSplitModalOpen(true); setIsFabOpen(false) }
  const openGroupedPayment = () => { setIsGroupedPaymentOpen(true); setIsFabOpen(false) }

  useEffect(() => {
    if (!routeNotice) return
    const timer = window.setTimeout(() => navigate(location.pathname, { replace: true, state: null }), 4200)
    return () => window.clearTimeout(timer)
  }, [location.pathname, navigate, routeNotice])

  useEffect(() => {
    if (!isFabOpen) return
    const closeOutside = (event: PointerEvent) => {
      const target = event.target as Node
      if (isFabOpen && !desktopAddRef.current?.contains(target) && !mobileFabRef.current?.contains(target) && !mobileAddActionsRef.current?.contains(target)) setIsFabOpen(false)
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsFabOpen(false)
    }
    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('keydown', closeOnEscape)
    return () => { document.removeEventListener('pointerdown', closeOutside); document.removeEventListener('keydown', closeOnEscape) }
  }, [isFabOpen])

  useEffect(() => {
    const openDraft = (event: Event) => {
      const draft = (event as CustomEvent<TransactionDraft>).detail
      if (!draft || !['expense', 'income', 'transfer'].includes(draft.type)) return
      setTransactionDraft(draft)
      setIsTxModalOpen(true)
    }
    window.addEventListener('rr:transaction-draft', openDraft)
    const widgetAction = new URLSearchParams(location.search).get('widgetAction')
    let widgetTimer = 0
    if (widgetAction === 'expense' && location.pathname === '/') {
      widgetTimer = window.setTimeout(() => {
        window.dispatchEvent(new CustomEvent('rr:transaction-draft', { detail: { type: 'expense' } }))
        navigate('/', { replace: true, state: location.state })
      }, 300)
    } else if (widgetAction === 'debt' && location.pathname === '/') {
      widgetTimer = window.setTimeout(() => {
        setIsDebtModalOpen(true)
        navigate('/', { replace: true, state: location.state })
      }, 300)
    } else if (widgetAction === 'split' && location.pathname === '/') {
      widgetTimer = window.setTimeout(() => {
        setIsSplitModalOpen(true)
        navigate('/', { replace: true, state: location.state })
      }, 300)
    } else if (widgetAction === 'spotlight' && location.pathname === '/') {
      widgetTimer = window.setTimeout(() => {
        setSearchOpen(true)
        navigate('/', { replace: true, state: location.state })
      }, 300)
    }
    return () => {
      window.removeEventListener('rr:transaction-draft', openDraft)
      if (widgetTimer) window.clearTimeout(widgetTimer)
    }
  }, [location.pathname, location.search, location.state, navigate])

  useEffect(() => {
    const modalOpen = isTxModalOpen || isDebtModalOpen || isSplitModalOpen || isGroupedPaymentOpen
    if (modalOpen && !modalHistoryRef.current) {
      window.history.pushState({ ...(window.history.state || {}), rrModalOpen: true }, '', window.location.href)
      modalHistoryRef.current = true
    } else if (!modalOpen && modalHistoryRef.current) {
      modalHistoryRef.current = false
      if (window.history.state?.rrModalOpen) window.history.back()
    }
    const closeOnBack = () => {
      if (!modalHistoryRef.current) return
      modalHistoryRef.current = false
      const backEvent = new Event('rr:modal-back', { cancelable: true })
      window.dispatchEvent(backEvent)
      if (backEvent.defaultPrevented) {
        window.history.pushState({ ...(window.history.state || {}), rrModalOpen: true }, '', window.location.href)
        modalHistoryRef.current = true
      } else {
        setIsTxModalOpen(false); setIsDebtModalOpen(false); setIsSplitModalOpen(false); setSharedFile(null)
      }
    }
    window.addEventListener('popstate', closeOnBack)
    return () => window.removeEventListener('popstate', closeOnBack)
  }, [isTxModalOpen, isDebtModalOpen, isSplitModalOpen, isGroupedPaymentOpen])

  useEffect(() => { setIsFabOpen(false) }, [location.pathname])

  useEffect(() => {
    const onKeys = (event: KeyboardEvent) => {
      if (!event.repeat && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); setSearchOpen(true) }
    }
    const onQuickAction = (event: Event) => {
      const action = (event as CustomEvent<string>).detail
      if (action === 'debt') { setIsDebtModalOpen(true); setIsFabOpen(false) }
      if (action === 'transaction') { setIsTxModalOpen(true); setIsFabOpen(false) }
      if (action === 'navbar') navigate('/settings?section=navbar')
    }
    window.addEventListener('keydown', onKeys)
    window.addEventListener('rr:open-quick-action', onQuickAction)
    return () => { window.removeEventListener('keydown', onKeys); window.removeEventListener('rr:open-quick-action', onQuickAction) }
  }, [navigate])

  useEffect(() => {
    if (!authenticatedUserId) return
    const refreshFinancialViews = () => window.dispatchEvent(new Event('rr:financial-data-changed'))
    const channel = supabase.channel(`financial-request-badges-${authenticatedUserId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'obligations' }, refreshFinancialViews)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'recurring_emis' }, refreshFinancialViews)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'settlements' }, refreshFinancialViews)
      .subscribe()
    return () => { void supabase.removeChannel(channel) }
  }, [authenticatedUserId])

  useEffect(() => {
    if (!authenticatedUserId) { setPendingJointInviteCount(0); return }
    let active = true
    const refreshInvites = async () => {
      const { count, error } = await supabase.from('account_members').select('id', { count: 'exact', head: true }).eq('profile_id', authenticatedUserId).eq('status', 'PENDING')
      if (active) setPendingJointInviteCount(error ? 0 : count || 0)
    }
    void refreshInvites()
    window.addEventListener('rr:financial-data-changed', refreshInvites)
    return () => { active = false; window.removeEventListener('rr:financial-data-changed', refreshInvites) }
  }, [authenticatedUserId])

  useEffect(() => {
    const checkSharedFiles = async () => {
      try {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const request = indexedDB.open('FinOS-Share', 1)
          request.onsuccess = () => resolve(request.result)
          request.onerror = () => reject(request.error)
        })
        if (!db.objectStoreNames.contains('shared-files')) return
        const tx = db.transaction('shared-files', 'readwrite')
        const store = tx.objectStore('shared-files')
        const getRequest = store.get('latest-image')
        getRequest.onsuccess = () => {
          const file = getRequest.result
          if (file) { setSharedFile(file); setIsTxModalOpen(true); store.delete('latest-image') }
        }
      } catch { console.log('No shared file is available to import') }
    }
    void checkSharedFiles()
  }, [])
  return (
    <DashboardInsightsContext.Provider value={notificationSummary}>
    <WorkspaceLayoutContext.Provider value={workspace}>
    <div className="app-shell workspace-shell relative min-h-screen bg-transparent font-sans text-[var(--ink)]" data-sidebar-collapsed={sidebarCollapsed ? 'true' : 'false'}>
      <WorkspaceNavigation onSearch={() => setSearchOpen(true)} open={navigationOpen} onOpen={() => { setIsFabOpen(false); setNavigationOpen(true) }} onClose={() => setNavigationOpen(false)} collapsed={sidebarCollapsed} onToggle={() => { if (window.matchMedia('(min-width: 1600px)').matches) setSidebarCollapsed(value => !value); else { setIsFabOpen(false); setNavigationOpen(true) } }} desktopPins={workspace.navbarLayout.desktopSelectedUrls} isMobile={workspace.isMobile} drawerPins={workspace.isMobile ? workspace.navbarLayout.mobileSelectedUrls : workspace.navbarLayout.desktopSelectedUrls} flags={flags} activePath={activeNavigationKey} brand={<button type="button" onClick={openAbout} className="workspace-brand-button" aria-label="About RR Capital and its creator" title="RR Capital · About the creator"><img src={LAUNCHER_ICON_PATHS[launcherIcon]} alt="" /><span className="workspace-brand-copy"><b>RR Capital</b><small>Personal finance</small></span></button>} prefetch={prefetchRoute} pendingCount={pendingCount} />
      <header className="workspace-utility-header" aria-label="Workspace utilities">
        <div id="workspace-page-controls" className="workspace-page-controls" />
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <LiquidSearchTrigger onOpen={() => setSearchOpen(true)} />
          {(notificationSummary.offline.pendingCount > 0 || notificationSummary.offline.failedCount > 0 || !notificationSummary.offline.isOnline) && <Link to="/offline" className="hidden items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--app-panel)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--muted)] xl:inline-flex" aria-label={`Offline status: ${notificationSummary.offline.pendingCount} pending, ${notificationSummary.offline.failedCount} failed`} title="Offline sync status">
            {notificationSummary.offline.isOnline ? <Wifi className="h-3.5 w-3.5 text-emerald-500" /> : <WifiOff className="h-3.5 w-3.5 text-amber-500" />}
            <span>{notificationSummary.offline.failedCount ? `${notificationSummary.offline.failedCount} failed` : `${notificationSummary.offline.pendingCount} syncing`}</span>
          </Link>}
          <Link to="/notifications" aria-label={unreadCount ? `Notifications and approvals, ${unreadCount} unread` : 'Notifications and approvals'} title="Notifications & approvals" aria-current={location.pathname === '/notifications' ? 'page' : undefined} className="app-header-icon">
            <Bell className="app-header-action-glyph" />{unreadCount > 0 && <span className="app-header-icon__badge">{unreadCount > 99 ? '99+' : unreadCount}</span>}
          </Link>
        </div>
      </header>

      {typeof document !== 'undefined' && createPortal(
        <div ref={desktopAddRef} className="app-desktop-add">
          <div aria-hidden={!isFabOpen} className={`app-fab-actions absolute bottom-[calc(100%+0.65rem)] right-0 flex flex-col items-end gap-2 ${isFabOpen ? 'is-open' : ''}`}>
            <button type="button" tabIndex={isFabOpen ? 0 : -1} disabled={!isFabOpen} onClick={openTransaction} className="flex min-h-12 items-center gap-3 rounded-full border border-[var(--line)] bg-[var(--app-panel-strong)] px-4 text-sm font-medium text-[var(--ink)] shadow-xl"><span>Transaction</span><span className="rounded-full bg-[var(--brand-primary)] p-2 text-white"><CreditCard className="h-4 w-4" /></span></button>
            <button type="button" tabIndex={isFabOpen ? 0 : -1} disabled={!isFabOpen} onClick={openDebt} className="flex min-h-12 items-center gap-3 rounded-full border border-[var(--line)] bg-[var(--app-panel-strong)] px-4 text-sm font-medium text-[var(--ink)] shadow-xl"><span>Debt / IOU</span><span className="rounded-full bg-emerald-600 p-2 text-white"><Users className="h-4 w-4" /></span></button>
            <button type="button" tabIndex={isFabOpen ? 0 : -1} disabled={!isFabOpen} onClick={openSplit} className="flex min-h-12 items-center gap-3 rounded-full border border-[var(--line)] bg-[var(--app-panel-strong)] px-4 text-sm font-medium text-[var(--ink)] shadow-xl"><span>Split a Bill</span><span className="rounded-full bg-violet-600 p-2 text-white"><Users className="h-4 w-4" /></span></button>
            <button type="button" tabIndex={isFabOpen ? 0 : -1} disabled={!isFabOpen} onClick={openGroupedPayment} className="flex min-h-12 items-center gap-3 rounded-full border border-[var(--line)] bg-[var(--app-panel-strong)] px-4 text-sm font-medium text-[var(--ink)] shadow-xl"><span>Pay from Accounts</span><span className="rounded-full bg-emerald-600 p-2 text-white"><Wallet className="h-4 w-4" /></span></button>
          </div>
          <button ref={desktopFabRef} type="button" data-contrast={fabContrast} aria-label={isFabOpen ? 'Close add menu' : 'Open add menu'} aria-expanded={isFabOpen} onClick={() => setIsFabOpen(value => !value)} className={`app-desktop-fab app-glass-fab grid h-11 w-11 place-items-center rounded-full transition duration-200 hover:-translate-y-0.5 active:scale-95 ${isFabOpen ? 'is-open' : ''}`}><Plus className="app-fab-icon relative z-[1] h-5 w-5" /></button>
        </div>,
        document.body
      )}

      <div className="app-mobile-context workspace-mobile-header fixed inset-x-0 top-0 z-50 flex h-14 items-center justify-between border-b px-4 md:hidden">
        <div className="workspace-mobile-brand"><button type="button" className="app-header-icon" aria-label="Open more pages" aria-haspopup="dialog" aria-expanded={navigationOpen} aria-controls="workspace-navigation-drawer" onClick={() => { setIsFabOpen(false); setNavigationOpen(true) }}><Menu className="h-4 w-4" /></button>        <button type="button" onClick={openAbout} className="flex min-w-0 items-center gap-2 text-left" aria-label="About RR Capital and its creator"><span className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-lg bg-[#f8f9fa]"><img src={LAUNCHER_ICON_PATHS[launcherIcon]} alt="" className="h-7 w-7 object-contain" /></span><span className="truncate text-sm font-semibold">RR Capital</span></button>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <LiquidSearchTrigger onOpen={() => setSearchOpen(true)} />
          <Link to="/notifications" aria-label={unreadCount ? `Notifications and approvals, ${unreadCount} unread` : 'Notifications and approvals'} aria-current={location.pathname === '/notifications' ? 'page' : undefined} className="app-header-icon"><Bell className="app-header-action-glyph" />{unreadCount > 0 && <span className="app-header-icon__badge">{unreadCount > 99 ? '99+' : unreadCount}</span>}</Link>
          {(notificationSummary.offline.pendingCount > 0 || notificationSummary.offline.failedCount > 0 || !notificationSummary.offline.isOnline) && <Link to="/offline" className="grid h-10 w-10 place-items-center rounded-full border border-[var(--line)] bg-[var(--app-panel)] text-[var(--muted)]" aria-label={`Offline status: ${notificationSummary.offline.pendingCount} pending, ${notificationSummary.offline.failedCount} failed`} title="Offline sync status">{notificationSummary.offline.isOnline ? <Wifi className="h-4 w-4 text-emerald-500" /> : <WifiOff className="h-4 w-4 text-amber-500" />}</Link>}
          <Link to="/settings" aria-label="Settings" aria-current={settingsIsActive ? 'page' : undefined} className={`app-header-icon ${settingsIsActive ? 'is-active' : ''}`}><Settings className="h-5 w-5" /></Link>
        </div>
      </div>
      <CreatorProfileDialog isOpen={isAboutOpen} onClose={closeAbout} motionEnabled={creatorMotionEnabled} onRequestMotion={requestCreatorMotion} />
        <LiquidSearch isExpanded={searchOpen} onClose={() => setSearchOpen(false)} flags={flags} />
      {routeNotice && <div role="status" className="fixed left-1/2 top-[4.5rem] z-[70] -translate-x-1/2 rounded-full border border-[var(--line)] bg-[var(--app-panel-strong)] px-4 py-2 text-sm text-[var(--ink)] shadow-lg">{routeNotice}</div>}

      <main data-main-scroll-container className="app-main relative z-[41] min-h-screen pt-[calc(3.5rem+env(safe-area-inset-top,0px))] pb-[calc(96px+env(safe-area-inset-bottom,0px))] md:pt-16 md:pb-0">
        {location.pathname !== '/' && location.pathname !== '/settings' && <PageGuidance page={location.pathname} />}
        {children}
      </main>
      <LiquidGlassSwitcher as="nav" activeKey={activeNavigationKey} label="Mobile navigation" className="app-mobile-nav md:hidden" elementRef={node => { mobileNavRef.current = node }} dataContrast={mobileNavContrast}>
        <div className="app-mobile-nav__group app-mobile-nav__group--left"><Link to="/" onClick={() => setIsFabOpen(false)} aria-current={location.pathname === '/' ? 'page' : undefined} {...liquidGlassItemProps('/', location.pathname === '/')}><MobileDashboardIcon className="h-5 w-5" /><span>Dashboard</span></Link>{mobileCustomRoutes[0] && MobileFirstIcon && <Link to={mobileCustomRoutes[0].path} onClick={() => setIsFabOpen(false)} onPointerEnter={() => prefetchRoute(mobileCustomRoutes[0].path)} onFocus={() => prefetchRoute(mobileCustomRoutes[0].path)} aria-current={location.pathname === mobileCustomRoutes[0].path ? 'page' : undefined} {...liquidGlassItemProps(mobileCustomRoutes[0].path, location.pathname === mobileCustomRoutes[0].path)}><MobileFirstIcon className="h-5 w-5" /><span>{mobileCustomRoutes[0].title}</span></Link>}</div>
        <button ref={mobileFabRef} type="button" data-contrast={fabContrast} aria-label={isFabOpen ? 'Close add menu' : 'Add transaction or debt'} aria-expanded={isFabOpen} onClick={() => setIsFabOpen(value => !value)} className={`app-mobile-fab app-glass-fab relative z-10 grid h-12 w-12 place-items-center justify-self-center rounded-full border shadow-[0_8px_24px_rgba(0,0,0,0.24)] transition-all duration-200 active:scale-95 ${isFabOpen ? 'is-open' : ''}`}><Plus className="app-fab-icon relative z-[1] h-6 w-6" /></button>
        <div className="app-mobile-nav__group app-mobile-nav__group--right">{mobileCustomRoutes[1] && MobileSecondIcon && <Link to={mobileCustomRoutes[1].path} onClick={() => setIsFabOpen(false)} onPointerEnter={() => prefetchRoute(mobileCustomRoutes[1].path)} onFocus={() => prefetchRoute(mobileCustomRoutes[1].path)} aria-current={location.pathname === mobileCustomRoutes[1].path ? 'page' : undefined} {...liquidGlassItemProps(mobileCustomRoutes[1].path, location.pathname === mobileCustomRoutes[1].path)}><MobileSecondIcon className="h-5 w-5" /><span>{mobileCustomRoutes[1].title}</span></Link>}{mobileCustomRoutes[2] && MobileThirdIcon && <Link to={mobileCustomRoutes[2].path} onClick={() => setIsFabOpen(false)} onPointerEnter={() => prefetchRoute(mobileCustomRoutes[2].path)} onFocus={() => prefetchRoute(mobileCustomRoutes[2].path)} aria-current={location.pathname === mobileCustomRoutes[2].path ? 'page' : undefined} {...liquidGlassItemProps(mobileCustomRoutes[2].path, location.pathname === mobileCustomRoutes[2].path)}><MobileThirdIcon className="h-5 w-5" /><span>{mobileCustomRoutes[2].title}</span></Link>}</div>
      </LiquidGlassSwitcher>

      <div ref={mobileAddActionsRef} role="group" aria-label="Quick add actions" aria-hidden={!isFabOpen} className={`app-fab-actions app-mobile-fab-actions md:hidden fixed bottom-[calc(100px+env(safe-area-inset-bottom))] z-[60] flex flex-col items-center gap-3 ${isFabOpen ? 'is-open' : ''}`}>
        <button type="button" tabIndex={isFabOpen ? 0 : -1} disabled={!isFabOpen} onClick={openTransaction} className="flex items-center gap-3 rounded-full border border-[var(--line)] bg-[var(--app-panel-strong)] px-4 py-2 text-[var(--ink)] shadow-xl"><span className="text-sm font-medium">Transaction</span><span className="rounded-full bg-[var(--brand-primary)] p-2 text-[#fff]"><CreditCard className="h-4 w-4" /></span></button>
        <button type="button" tabIndex={isFabOpen ? 0 : -1} disabled={!isFabOpen} onClick={openDebt} className="flex items-center gap-3 rounded-full border border-[var(--line)] bg-[var(--app-panel-strong)] px-4 py-2 text-[var(--ink)] shadow-xl"><span className="text-sm font-medium">Add Debt / IOU</span><span className="rounded-full bg-emerald-600 p-2 text-[#fff]"><Users className="h-4 w-4" /></span></button>
        <button type="button" tabIndex={isFabOpen ? 0 : -1} disabled={!isFabOpen} onClick={openSplit} className="flex items-center gap-3 rounded-full border border-[var(--line)] bg-[var(--app-panel-strong)] px-4 py-2 text-[var(--ink)] shadow-xl"><span className="text-sm font-medium">Split a Bill</span><span className="rounded-full bg-violet-600 p-2 text-[#fff]"><Users className="h-4 w-4" /></span></button>
        <button type="button" tabIndex={isFabOpen ? 0 : -1} disabled={!isFabOpen} onClick={openGroupedPayment} className="flex items-center gap-3 rounded-full border border-[var(--line)] bg-[var(--app-panel-strong)] px-4 py-2 text-[var(--ink)] shadow-xl"><span className="text-sm font-medium">Pay from Accounts</span><span className="rounded-full bg-emerald-600 p-2 text-[#fff]"><Wallet className="h-4 w-4" /></span></button>
      </div>

      <Suspense fallback={<div className="fixed inset-0 z-[70] grid place-items-center bg-black/55 p-4" role="status" aria-live="polite"><div className="surface-panel rounded-2xl px-5 py-4 text-sm text-[var(--muted)]">Opening form…</div></div>}>
        {isTxModalOpen && <TransactionModal isOpen onClose={() => { setIsTxModalOpen(false); setSharedFile(null); setTransactionDraft(null) }} initialFile={sharedFile} initialDraft={transactionDraft} />}
        {isDebtModalOpen && <AddDebtModal isOpen onClose={() => setIsDebtModalOpen(false)} />}
        {isSplitModalOpen && <SplitExpenseModal isOpen onClose={() => setIsSplitModalOpen(false)} onSuccess={() => { setIsSplitModalOpen(false); window.dispatchEvent(new Event('rr:financial-data-changed')) }} />}
        {isGroupedPaymentOpen && <GroupedPaymentModal isOpen onClose={() => setIsGroupedPaymentOpen(false)} onSuccess={() => { setIsGroupedPaymentOpen(false); window.dispatchEvent(new Event('rr:financial-data-changed')) }} />}
      </Suspense>
    </div>
    </WorkspaceLayoutContext.Provider>
    </DashboardInsightsContext.Provider>
  )
}
