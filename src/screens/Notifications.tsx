import DebtAdjustmentApprovals from '../components/DebtAdjustmentApprovals'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Bell, CalendarClock, Check, CheckCheck, ChevronRight, CloudUpload, History, Search, ShieldAlert, Trash2, Users, X, Settings2, SlidersHorizontal, ArrowDownWideNarrow, RotateCcw, Smartphone, Mail, MessageSquare, CircleCheck, CircleX } from 'lucide-react'
import { Capacitor } from '@capacitor/core'
import { Link } from 'react-router-dom'
import PageHeader from '../components/PageHeader'
import PageHeaderControls from '../components/PageHeaderControls'
import PendingRequests from '../components/PendingRequests'
import LiquidGlassSwitcher from '../components/ui/LiquidGlassSwitcher'
import { liquidGlassItemProps } from '../components/ui/liquidGlassSwitcherItem'
import { useNotificationSummaryContext } from '../lib/notificationSummary'
import JointAccountInvitations from '../components/JointAccountInvitations'
import { supabase } from '../lib/supabase'
import { usePageOwnerId, usePageSnapshot } from '../lib/pageData'
import { formatIndiaDateTime, toIndiaDateInputValue } from '../lib/financeDate'
import LiquidSwitch from '../components/ui/LiquidSwitch'
import ParsedTransactionApprovals from '../components/ParsedTransactionApprovals'
import { useParsedTransactionSuggestions } from '../lib/parsedTransactionSuggestions'
import { MessagingIntake } from '../lib/messagingIntake'

type TabKey = 'approvals' | 'alerts' | 'history'
type HistoryFilter = 'all' | 'unread' | 'read'
type AlertKind = 'offline' | 'account' | 'commitment' | 'approval'
type NotificationPreferences = { alertKinds: Record<AlertKind, boolean>; delivery: { inApp: boolean } }
type AlertSort = 'priority' | 'recent'
type HistoryEvent = { id: string; actor_profile_id: string | null; actor_name: string; event_type: string; title: string; detail: string; href: string; created_at: string; read_at: string | null }
const defaultPreferences: NotificationPreferences = { alertKinds: { offline: true, account: true, commitment: true, approval: true }, delivery: { inApp: true } }
const alertLabels: Record<AlertKind, string> = { approval: 'Pending approvals', commitment: 'Due soon', account: 'Account notices', offline: 'Offline sync' }
const priorityOf = (alert: { kind: AlertKind; title: string }) => alert.kind === 'approval' ? 0 : alert.kind === 'commitment' ? 1 : alert.kind === 'account' && /payment due/i.test(alert.title) ? 2 : alert.kind === 'account' ? 3 : 4

function getIndiaDayKey(value: string | Date) {
  return toIndiaDateInputValue(value instanceof Date ? value : new Date(value))
}

function ageLabel(value: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60_000))
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.floor(hours / 24)}d ago`
}

function urgencyForAlert(alert: { kind: AlertKind; title: string; detail: string }) {
  const text = `${alert.title} ${alert.detail}`.toLowerCase()
  if (/due today/.test(text)) return { label: 'Due today', tone: 'text-rose-600 bg-rose-500/10' }
  const dueIn = text.match(/due in (\d+) days?/)
  if (dueIn) {
    const days = Number(dueIn[1])
    return { label: `Due in ${days}d`, tone: days <= 3 ? 'text-amber-700 bg-amber-500/10' : 'text-[var(--muted)] bg-[var(--surface-strong)]' }
  }
  const dateMatch = text.match(/\b(20\d{2}-\d{2}-\d{2})\b/)
  if (dateMatch && alert.kind === 'commitment') {
    const today = getIndiaDayKey(new Date())
    const days = Math.ceil((Date.parse(`${dateMatch[1]}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000)
    if (days < 0) return { label: 'Overdue', tone: 'text-rose-600 bg-rose-500/10' }
    if (days === 0) return { label: 'Due today', tone: 'text-rose-600 bg-rose-500/10' }
    if (days <= 7) return { label: `Due in ${days}d`, tone: 'text-amber-700 bg-amber-500/10' }
  }
  if (alert.kind === 'approval') return { label: 'Action needed', tone: 'text-amber-700 bg-amber-500/10' }
  if (alert.kind === 'offline' && /fail|error|attention/i.test(text)) return { label: 'Needs attention', tone: 'text-rose-600 bg-rose-500/10' }
  return null
}

export default function Notifications() {
  const [tab, setTab] = useState<TabKey>('approvals')
  const [jointInviteCount, setJointInviteCount] = useState(0)
  const { items: parsedSuggestions } = useParsedTransactionSuggestions()
  const [actionHistoryError, setHistoryError] = useState('')
  const [undoItems, setUndoItems] = useState<HistoryEvent[]>([])
  const [testNotice, setTestNotice] = useState('')
  const [androidIntake, setAndroidIntake] = useState<{ sms: boolean; notifications: boolean; review: boolean } | null>(null)
  const undoTimerRef = useRef<number | null>(null)
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('all')
  const [historyQuery, setHistoryQuery] = useState('')
  const [selectedHistoryIds, setSelectedHistoryIds] = useState<Set<string>>(() => new Set())
  const [bulkBusy, setBulkBusy] = useState(false)
  const [preferencesOpen, setPreferencesOpen] = useState(false)
  const [preferences, setPreferences] = useState<NotificationPreferences>(defaultPreferences)
  const [alertSort, setAlertSort] = useState<AlertSort>('priority')
  const [sortMenuOpen, setSortMenuOpen] = useState(false)
  const sortMenuRef = useRef<HTMLDivElement>(null)
  const userId=usePageOwnerId()
  const summary = useNotificationSummaryContext()

  useEffect(() => () => { if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current) }, [])
  useEffect(() => {
    if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return
    let active = true
    const refresh = async () => {
      try {
        const [sms, notifications, review] = await Promise.all([MessagingIntake.checkSmsPermissions(), MessagingIntake.checkNotificationAccess(), MessagingIntake.checkNotificationPermission()])
        if (active) setAndroidIntake({ sms: sms.granted && sms.enabled, notifications: notifications.granted && notifications.enabled, review: review.granted && review.enabled })
      } catch { if (active) setAndroidIntake({ sms: false, notifications: false, review: false }) }
    }
    void refresh()
    window.addEventListener('focus', refresh)
    return () => { active = false; window.removeEventListener('focus', refresh) }
  }, [])

  useEffect(() => {
    if (!sortMenuOpen) return
    const closeOnOutside = (event: MouseEvent) => {
      if (!sortMenuRef.current?.contains(event.target as Node)) setSortMenuOpen(false)
    }
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setSortMenuOpen(false) }
    document.addEventListener('mousedown', closeOnOutside)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('mousedown', closeOnOutside)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [sortMenuOpen])

  useEffect(()=>{
    if(!userId) return
    try{
      const saved=localStorage.getItem(`rr:notification-preferences:${userId}`)
      if(saved){const parsed=JSON.parse(saved) as Partial<NotificationPreferences>;setPreferences({alertKinds:{...defaultPreferences.alertKinds,...(parsed.alertKinds || {})},delivery:{inApp:parsed.delivery?.inApp!==false}})}
    }catch{ /* Keep safe preferences if local storage is unavailable. */ }
  },[userId])

  const updatePreferences = (next: NotificationPreferences) => {
    setPreferences(next)
    if (userId) try { localStorage.setItem(`rr:notification-preferences:${userId}`, JSON.stringify(next)) } catch { /* Preferences remain active for this session. */ }
  }

  const approvalsCount = summary.approvalCount + jointInviteCount + parsedSuggestions.length
  const alertIcon = (kind: string) => kind === 'offline' ? <CloudUpload className="h-4 w-4" /> : kind === 'commitment' ? <CalendarClock className="h-4 w-4" /> : <ShieldAlert className="h-4 w-4" />

  const readHistory=useCallback(async()=>{
    const {data,error}=await supabase.from('notification_history_events').select('id,actor_profile_id,event_type,title,detail,href,created_at,read_at').eq('recipient_id',userId).is('dismissed_at',null).order('created_at',{ascending:false}).limit(50)
    if(error) throw error
    const rows=data || [],actorIds=[...new Set(rows.map(row=>row.actor_profile_id).filter((id):id is string=>Boolean(id)))]
    const result=actorIds.length?await supabase.rpc('profile_labels',{p_profile_ids:actorIds}):{data:[],error:null}
    if(result.error) throw result.error
    const labels=new Map<string,string>((result.data || []).map((row:{id:string;full_name:string|null;username:string|null})=>[row.id,row.full_name || row.username || 'Someone']))
    return rows.map(row=>({...row,actor_name:row.actor_profile_id?labels.get(row.actor_profile_id) || 'Someone':'Someone'})) as HistoryEvent[]
  },[userId])
  const historySnapshot=usePageSnapshot('notifications:history',readHistory)
  const history=historySnapshot.data || [],historyLoading=historySnapshot.isLoading,historyError=actionHistoryError || historySnapshot.error || ''
  const loadHistory=historySnapshot.refresh
  const setHistory=(update:(rows:HistoryEvent[])=>HistoryEvent[])=>historySnapshot.mutate(update)
  useEffect(()=>{
    const refresh=()=>{void loadHistory()}
    const channel=supabase.channel('notification-history-live').on('postgres_changes',{event:'*',schema:'public',table:'notification_history_events'},refresh).subscribe()
    const timer=window.setInterval(refresh,60000)
    return()=>{window.clearInterval(timer);void supabase.removeChannel(channel)}
  },[loadHistory])

  const offerUndo = (items: HistoryEvent[]) => {
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current)
    setUndoItems(items)
    undoTimerRef.current = window.setTimeout(() => setUndoItems([]), 8000)
  }
  const undoDismiss = async () => {
    const items = undoItems
    if (!items.length) return
    const { error } = await supabase.from('notification_history_events').update({ dismissed_at: null }).in('id', items.map(item => item.id))
    if (error) { setHistoryError('Could not restore the dismissed history item(s). Please try again.'); return }
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current)
    setHistory(current => [...items, ...current.filter(item => !items.some(restored => restored.id === item.id))].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)))
    setUndoItems([])
    setHistoryError('')
  }
  const updateHistoryEvent = async (event: HistoryEvent, patch: { read_at?: string | null; dismissed_at?: string | null }) => {
    const { error } = await supabase.from('notification_history_events').update(patch).eq('id', event.id)
    if (error) { setHistoryError('Could not update this history item. Please try again.'); return }
    if (patch.dismissed_at) { offerUndo([event]); setHistory(items => items.filter(item => item.id !== event.id)) }
    else setHistory(items => items.map(item => item.id === event.id ? { ...item, read_at: patch.read_at ?? null } : item))
    setHistoryError('')
  }

  const unreadHistoryCount = history.filter(event => !event.read_at).length
  const filteredHistory = useMemo(() => {
    const query = historyQuery.trim().toLocaleLowerCase()
    return history.filter(event => {
      if (historyFilter === 'unread' && event.read_at) return false
      if (historyFilter === 'read' && !event.read_at) return false
      if (!query) return true
      return [event.actor_name, event.title, event.detail, event.event_type.replace(/_/g, ' ')]
        .some(value => value.toLocaleLowerCase().includes(query))
    })
  }, [history, historyFilter, historyQuery])
  const visibleAlerts = useMemo(() => summary.alerts
    .filter(() => preferences.delivery.inApp)
    .filter(alert => preferences.alertKinds[alert.kind])
    .slice()
    .sort((a, b) => alertSort === 'priority'
      ? priorityOf(a) - priorityOf(b) || a.title.localeCompare(b.title)
      : (summary.alerts as Array<(typeof summary.alerts)[number]>).indexOf(a) - (summary.alerts as Array<(typeof summary.alerts)[number]>).indexOf(b)), [summary.alerts, preferences, alertSort])
  const selectedVisibleCount = filteredHistory.filter(event => selectedHistoryIds.has(event.id)).length
  const allVisibleSelected = filteredHistory.length > 0 && filteredHistory.every(event => selectedHistoryIds.has(event.id))
  const toggleHistorySelection = (id: string) => setSelectedHistoryIds(current => {
    const next = new Set(current)
    if (next.has(id)) next.delete(id); else next.add(id)
    return next
  })
  const setVisibleHistorySelection = (selected: boolean) => setSelectedHistoryIds(current => {
    const next = new Set(current)
    filteredHistory.forEach(event => selected ? next.add(event.id) : next.delete(event.id))
    return next
  })
  const runBulkHistoryAction = async (action: 'read' | 'unread' | 'dismiss') => {
    const ids = [...selectedHistoryIds].filter(id => filteredHistory.some(event => event.id === id))
    if (!ids.length) return
    setBulkBusy(true)
    const patch: { read_at?: string | null; dismissed_at?: string } = action === 'dismiss' ? { dismissed_at: new Date().toISOString() } : { read_at: action === 'read' ? new Date().toISOString() : null }
    const { error } = await supabase.from('notification_history_events').update(patch).in('id', ids)
    if (error) setHistoryError('Could not update the selected history items. Please try again.')
    else {
      if (action === 'dismiss') { offerUndo(filteredHistory.filter(event => ids.includes(event.id))); setHistory(current => current.filter(event => !ids.includes(event.id))) }
      else setHistory(current => current.map(event => ids.includes(event.id) ? { ...event, read_at: patch.read_at ?? null } : event))
      setSelectedHistoryIds(new Set())
      setHistoryError('')
    }
    setBulkBusy(false)
  }
  const groupedHistory = useMemo(() => {
    const today = getIndiaDayKey(new Date())
    const yesterdayDate = new Date(`${today}T00:00:00Z`)
    yesterdayDate.setUTCDate(yesterdayDate.getUTCDate() - 1)
    const yesterday = yesterdayDate.toISOString().slice(0, 10)
    const groups: { key: 'today' | 'yesterday' | 'earlier'; title: string; events: HistoryEvent[] }[] = [
      { key: 'today', title: 'Today', events: [] },
      { key: 'yesterday', title: 'Yesterday', events: [] },
      { key: 'earlier', title: 'Earlier', events: [] },
    ]
    filteredHistory.forEach(event => {
      const day = getIndiaDayKey(event.created_at)
      const group = day === today ? groups[0] : day === yesterday ? groups[1] : groups[2]
      group.events.push(event)
    })
    return groups.filter(group => group.events.length > 0)
  }, [filteredHistory])

  return (
    <div className="page-shell mx-auto w-full max-w-6xl animate-in fade-in duration-300 pb-32">
      <PageHeader title="Notifications & approvals" description="Requests and account activity that need your attention." icon={<Bell className="text-[var(--brand-primary-active)]" />} />
      <PageHeaderControls><LiquidGlassSwitcher activeKey={tab} label="Notification views" role="tablist" className="app-modal-liquid-switcher app-notification-tabs mb-5 w-full">
        <button id="notifications-approvals-tab" type="button" role="tab" aria-selected={tab === 'approvals'} aria-controls="notifications-panel" {...liquidGlassItemProps('approvals', tab === 'approvals', 'min-h-11 flex-1 justify-center gap-1 px-2 text-center text-xs font-semibold')} onClick={() => setTab('approvals')}>
          <span>Approvals</span><span className="navbar-viewport-switcher__count">{approvalsCount}</span>
        </button>
        <button id="notifications-alerts-tab" type="button" role="tab" aria-selected={tab === 'alerts'} aria-controls="notifications-panel" {...liquidGlassItemProps('alerts', tab === 'alerts', 'min-h-11 flex-1 justify-center gap-1 px-2 text-center text-xs font-semibold')} onClick={() => setTab('alerts')}>
          <span>Alerts</span><span className="navbar-viewport-switcher__count">{summary.alerts.length}</span>
        </button>
        <button id="notifications-history-tab" type="button" role="tab" aria-selected={tab === 'history'} aria-controls="notifications-panel" {...liquidGlassItemProps('history', tab === 'history', 'min-h-11 flex-1 justify-center gap-1 px-2 text-center text-xs font-semibold')} onClick={() => setTab('history')}>
          <span>History</span><span className="navbar-viewport-switcher__count">{unreadHistoryCount}</span>
        </button>
      </LiquidGlassSwitcher></PageHeaderControls>

      <section id="notifications-panel" role="tabpanel" aria-labelledby={tab === 'approvals' ? 'notifications-approvals-tab' : tab === 'alerts' ? 'notifications-alerts-tab' : 'notifications-history-tab'}>
        {tab === 'approvals' ? <div className="space-y-4"><p className="px-1 text-xs text-[var(--muted)]">Oldest pending requests appear first. Review the requester, requested change, and submission time before deciding.</p><ParsedTransactionApprovals /><DebtAdjustmentApprovals /><JointAccountInvitations onCountChange={setJointInviteCount} /><div className="surface-panel rounded-3xl p-4 sm:p-6"><PendingRequests showEmpty /></div></div> : tab === 'alerts' ? (
          <div className="space-y-3">
            <div className="surface-panel flex min-w-0 items-center justify-between gap-2 rounded-2xl p-2 sm:p-2.5">
              <button type="button" aria-expanded={preferencesOpen} onClick={() => setPreferencesOpen(value => !value)} className={`inline-flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-xl border px-2.5 text-left transition-all sm:flex-none sm:px-3.5 ${preferencesOpen ? 'border-[var(--brand-primary)]/30 bg-[var(--brand-tint)] shadow-sm' : 'border-transparent bg-[var(--surface)]/55 hover:border-[var(--ed-border)] hover:bg-[var(--surface-strong)]'}`}><span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg transition-colors ${preferencesOpen ? 'bg-[var(--brand-primary)] text-white' : 'bg-[var(--brand-tint)] text-[var(--brand-primary-active)]'}`}><Settings2 className="h-4 w-4" /></span><span className={`truncate text-xs font-semibold sm:text-sm ${preferencesOpen ? 'text-[var(--brand-primary-active)]' : 'text-[var(--ink)]'}`}>Preferences</span><ChevronRight className={`h-3.5 w-3.5 shrink-0 text-[var(--muted)] transition-transform ${preferencesOpen ? 'rotate-90' : ''}`} /></button>
              <div className="relative shrink-0" ref={sortMenuRef}>
                <button type="button" aria-label="Sort alerts" aria-haspopup="menu" aria-expanded={sortMenuOpen} onClick={() => setSortMenuOpen(open => !open)} className="notification-sort-glass flex min-h-10 items-center gap-2 rounded-xl px-2.5 sm:px-3">
                  <ArrowDownWideNarrow aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-[var(--brand-primary-active)]" />
                  <span className="text-left"><span className="block text-[9px] font-medium uppercase leading-none tracking-[.08em] text-[var(--muted)]">Sort</span><span className="mt-1 block text-[11px] font-bold leading-none text-[var(--ink)] sm:text-xs">{alertSort === 'priority' ? 'Priority' : 'Recent'}</span></span>
                  <ChevronRight aria-hidden="true" className={`h-3.5 w-3.5 shrink-0 rotate-90 text-[var(--muted)] transition-transform ${sortMenuOpen ? 'rotate-[270deg]' : ''}`} />
                </button>
                <div role="menu" aria-label="Sort alerts" className={`rr-menu-surface notification-sort-menu absolute right-0 top-[calc(100%+8px)] z-50 min-w-[184px] origin-top-right rounded-2xl p-1.5 transition-all duration-200 ${sortMenuOpen ? 'visible translate-y-0 scale-100 opacity-100' : 'invisible -translate-y-1.5 scale-[.97] opacity-0'}`}>
                  <p className="px-2.5 pb-1 pt-1.5 text-[9px] font-bold uppercase tracking-[.12em] text-[var(--muted)]">Show alerts by</p>
                  {([{ value: 'priority', title: 'Priority', detail: 'Urgent items first' }, { value: 'recent', title: 'Most recent', detail: 'Newest alerts first' }] as const).map(option => <button key={option.value} type="button" role="menuitemradio" aria-checked={alertSort === option.value} onClick={() => { setAlertSort(option.value); setSortMenuOpen(false) }} className={`notification-sort-option flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors ${alertSort === option.value ? 'is-selected' : ''}`}><span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[var(--surface-strong)] text-[var(--brand-primary-active)]"><ArrowDownWideNarrow aria-hidden="true" className="h-3.5 w-3.5" /></span><span className="min-w-0 flex-1"><span className="block text-xs font-semibold text-[var(--ink)]">{option.title}</span><span className="mt-0.5 block text-[10px] text-[var(--muted)]">{option.detail}</span></span>{alertSort === option.value && <Check aria-hidden="true" className="h-4 w-4 shrink-0 text-[var(--brand-primary-active)]" />}</button>)}
                </div>
              </div>
            </div>
            {preferencesOpen && <div className="surface-panel rounded-2xl p-4 sm:p-5">
              <div className="mb-4 flex items-start gap-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--brand-tint)] text-[var(--brand-primary-active)]"><SlidersHorizontal className="h-4 w-4" /></span><div><h2 className="text-sm font-semibold text-[var(--ink)]">Notification preferences</h2><p className="mt-0.5 text-xs text-[var(--muted)]">Choose what appears in your in-app feed.</p></div></div>
              <div className="grid gap-2 sm:grid-cols-2">{(['approval', 'commitment', 'account', 'offline'] as const).map(kind => <div key={kind} className="flex min-h-12 items-center justify-between gap-3 rounded-xl border border-[var(--ed-border)] bg-[var(--surface)]/65 px-3.5 py-2.5 transition-colors hover:bg-[var(--surface-strong)]"><span className="text-sm font-medium text-[var(--ink)]">{alertLabels[kind]}</span><LiquidSwitch aria-label={`Show ${alertLabels[kind]} alerts`} checked={preferences.alertKinds[kind]} onCheckedChange={checked => updatePreferences({ ...preferences, alertKinds: { ...preferences.alertKinds, [kind]: checked } })} size="sm" /></div>)}</div>
              <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-[var(--ed-border)] bg-[var(--surface)]/65 px-3.5 py-2.5"><div><p className="text-sm font-medium text-[var(--ink)]">In-app delivery</p><p className="text-xs text-[var(--muted)]">Show alerts in this feed</p></div><LiquidSwitch aria-label="Deliver notifications in app" checked={preferences.delivery.inApp} onCheckedChange={checked => updatePreferences({ ...preferences, delivery: { inApp: checked } })} size="sm" /></div>
              <div className="mt-4 rounded-xl border border-[var(--ed-border)] bg-[var(--surface)]/55 p-3.5">
                <div className="mb-2 flex items-center justify-between gap-2"><h3 className="text-xs font-bold text-[var(--ink)]">Delivery & device status</h3>{androidIntake && <span className="rounded-full bg-emerald-500/10 px-2 py-1 text-[10px] font-semibold text-emerald-700">Android device</span>}</div>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="flex items-center justify-between gap-2 rounded-lg bg-[var(--surface-strong)]/65 px-3 py-2"><span className="flex items-center gap-2 text-xs font-medium text-[var(--ink)]"><Bell className="h-3.5 w-3.5" />In-app</span><span className="text-[10px] font-semibold text-emerald-700">{preferences.delivery.inApp ? 'On' : 'Off'}</span></div>
                  {([{ label: 'Push', Icon: Smartphone }, { label: 'Email', Icon: Mail }, { label: 'SMS alerts', Icon: MessageSquare }] as const).map(channel => <div key={channel.label} className="flex items-center justify-between gap-2 rounded-lg bg-[var(--surface-strong)]/65 px-3 py-2"><span className="flex items-center gap-2 text-xs font-medium text-[var(--ink)]"><channel.Icon className="h-3.5 w-3.5" />{channel.label}</span><span className="text-[10px] font-semibold text-[var(--muted)]">Not connected</span></div>)}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2"><button type="button" disabled={!preferences.delivery.inApp} onClick={() => setTestNotice('In-app test passed — this feed can display notifications.')} className="min-h-8 rounded-lg border border-[var(--ed-border)] bg-[var(--surface)] px-3 text-[11px] font-semibold text-[var(--brand-primary-active)] disabled:cursor-not-allowed disabled:opacity-45">Test in-app</button><button type="button" disabled className="min-h-8 rounded-lg border border-[var(--ed-border)] px-3 text-[11px] font-semibold text-[var(--muted)] opacity-55">External delivery tests unavailable</button>{testNotice && <span role="status" className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700"><CircleCheck className="h-3.5 w-3.5" />{testNotice}</span>}</div>
                {androidIntake ? <div className="mt-3 border-t border-[var(--ed-border)] pt-2.5"><p className="mb-1.5 text-[10px] font-bold uppercase tracking-wide text-[var(--muted)]">Incoming transaction parsing · this device</p><div className="flex flex-wrap gap-x-4 gap-y-1.5 text-[11px]">{([{ label: 'Bank SMS capture', on: androidIntake.sms }, { label: 'Bank notification capture', on: androidIntake.notifications }, { label: 'Review reminders', on: androidIntake.review }] as const).map(item => <span key={item.label} className={`inline-flex items-center gap-1 ${item.on ? 'text-emerald-700' : 'text-[var(--muted)]'}`}>{item.on ? <CircleCheck className="h-3 w-3" /> : <CircleX className="h-3 w-3" />}{item.label}: {item.on ? 'On' : 'Off'}</span>)}</div></div> : <p className="mt-2 text-[10px] text-[var(--muted)]">Bank SMS/notification parsing is an Android-only on-device feature and does not send SMS alerts.</p>}
              </div>
            </div>}
            {summary.loading && visibleAlerts.length === 0 && <div role="status" className="surface-panel rounded-2xl p-5 text-sm text-[var(--muted)]">Checking your accounts and schedules…</div>}
            {visibleAlerts.map(alert => { const urgency = urgencyForAlert(alert); return <Link key={alert.id} to={alert.href} className="surface-panel flex items-center gap-3 rounded-2xl p-4 transition-colors hover:bg-[var(--surface-strong)]">
              <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${alert.kind === 'offline' ? 'bg-amber-500/12 text-amber-700' : alert.kind === 'commitment' ? 'bg-violet-500/12 text-violet-700' : 'bg-rose-500/12 text-rose-700'}`}>{alertIcon(alert.kind)}</span>
              <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-2"><span className="text-sm font-semibold text-[var(--ink)]">{alert.title}</span>{urgency && <span className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${urgency.tone}`}>{urgency.label}</span>}</span><span className="mt-1 block truncate text-xs text-[var(--muted)]">{alert.detail}</span></span>
              <span className="shrink-0 text-xs font-semibold text-[var(--brand-primary-active)]">View</span>
            </Link>})}
            {!summary.loading && visibleAlerts.length === 0 && <div className="surface-panel rounded-3xl px-5 py-12 text-center"><span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-[var(--brand-tint)] text-[var(--brand-primary-active)]"><Bell className="h-5 w-5" /></span><h2 className="mt-4 text-base font-semibold">{summary.alerts.length ? 'No alerts to show' : 'No actionable alerts'}</h2><p className="mt-1 text-sm text-[var(--muted)]">{summary.alerts.length ? 'Turn on in-app delivery or an alert type in Preferences.' : 'Your offline queue, account thresholds, and upcoming installments look clear.'}</p></div>}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3 px-1"><p className="text-xs text-[var(--muted)]">Recent approvals, repayments, and joint-account decisions.</p>{unreadHistoryCount > 0 && <button type="button" onClick={() => void Promise.all(history.filter(event => !event.read_at).map(event => updateHistoryEvent(event, { read_at: new Date().toISOString() })))} className="shrink-0 inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--brand-primary-active)]"><CheckCheck className="h-3.5 w-3.5" />Mark all read</button>}</div>
            <div className="surface-panel flex flex-col gap-3 rounded-2xl p-3 sm:flex-row sm:items-center sm:justify-between">
              <label className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-[var(--ed-border)] bg-[var(--surface)] px-3 py-2.5 focus-within:ring-2 focus-within:ring-[var(--brand-primary)]/30">
                <Search className="h-4 w-4 shrink-0 text-[var(--muted)]" />
                <input type="search" value={historyQuery} onChange={event => setHistoryQuery(event.target.value)} placeholder="Search people or events" aria-label="Search notification history by person or event" className="min-w-0 flex-1 bg-transparent text-sm text-[var(--ink)] outline-none placeholder:text-[var(--muted)]" />
                {historyQuery && <button type="button" onClick={() => setHistoryQuery('')} aria-label="Clear history search" className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-[var(--muted)] hover:bg-[var(--surface-strong)]"><X className="h-4 w-4" /></button>}
              </label>
              <div role="group" aria-label="Filter notification history" className="flex shrink-0 items-center gap-1 rounded-xl bg-[var(--surface-strong)] p-1">
                {(['all', 'unread', 'read'] as const).map(filter => <button key={filter} type="button" aria-pressed={historyFilter === filter} onClick={() => setHistoryFilter(filter)} className={`min-h-9 rounded-lg px-3 text-xs font-semibold capitalize transition-colors ${historyFilter === filter ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm' : 'text-[var(--muted)] hover:text-[var(--ink)]'}`}>{filter}</button>)}
              </div>
            </div>
            {filteredHistory.length > 0 && <div className="surface-panel flex flex-wrap items-center gap-2 rounded-2xl p-3">
              <label className="inline-flex min-h-9 items-center gap-2 px-1 text-xs font-semibold text-[var(--ink)]"><input type="checkbox" checked={allVisibleSelected} onChange={event => setVisibleHistorySelection(event.target.checked)} aria-label="Select all visible history items" className="h-4 w-4 accent-[var(--brand-primary)]" />Select visible ({filteredHistory.length})</label>
              {selectedVisibleCount > 0 && <><span className="mr-auto text-xs text-[var(--muted)]">{selectedVisibleCount} selected</span><button type="button" disabled={bulkBusy} onClick={() => void runBulkHistoryAction('read')} className="rounded-lg px-3 py-2 text-xs font-semibold text-[var(--brand-primary-active)] hover:bg-[var(--surface-strong)] disabled:opacity-50">Mark read</button><button type="button" disabled={bulkBusy} onClick={() => void runBulkHistoryAction('unread')} className="rounded-lg px-3 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-strong)] disabled:opacity-50">Mark unread</button><button type="button" disabled={bulkBusy} onClick={() => void runBulkHistoryAction('dismiss')} className="inline-flex items-center gap-1 rounded-lg px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-500/10 disabled:opacity-50"><Trash2 className="h-3.5 w-3.5" />Dismiss</button></>}
            </div>}
            {historyError && <p role="alert" className="rounded-xl border border-rose-500/20 bg-rose-500/5 p-3 text-xs text-rose-600">{historyError}</p>}
            {undoItems.length > 0 && <div role="status" className="surface-panel flex items-center justify-between gap-3 rounded-xl border border-[var(--brand-primary)]/20 px-3.5 py-2.5"><span className="text-xs text-[var(--ink)]">{undoItems.length === 1 ? 'History item dismissed.' : `${undoItems.length} history items dismissed.`}</span><button type="button" onClick={() => void undoDismiss()} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-bold text-[var(--brand-primary-active)] hover:bg-[var(--surface-strong)]"><RotateCcw className="h-3.5 w-3.5" />Undo</button></div>}
            {historyLoading && history.length === 0 && <div role="status" className="surface-panel rounded-2xl p-5 text-sm text-[var(--muted)]">Loading recent history…</div>}
            {groupedHistory.map(group => <section key={group.key} aria-labelledby={`history-${group.key}-heading`} className="space-y-2.5">
              <h2 id={`history-${group.key}-heading`} className="flex items-center gap-2 px-1 pt-2 text-xs font-bold uppercase tracking-[0.12em] text-[var(--muted)]">{group.title}<span className="rounded-full bg-[var(--surface-strong)] px-2 py-0.5 text-[10px] tracking-normal">{group.events.length}</span></h2>
              {group.events.map(event => <article key={event.id} className={`surface-panel flex items-start gap-3 rounded-2xl p-4 ${event.read_at ? '' : 'border-[var(--brand-primary)]/25'}`}>
              <input type="checkbox" checked={selectedHistoryIds.has(event.id)} onChange={() => toggleHistorySelection(event.id)} aria-label={`Select ${event.title}`} className="mt-3 h-4 w-4 shrink-0 accent-[var(--brand-primary)]" />
              <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${event.event_type.includes('declined') ? 'bg-rose-500/10 text-rose-600' : event.event_type.includes('joint') ? 'bg-violet-500/10 text-violet-600' : 'bg-emerald-500/10 text-emerald-600'}`}>{event.event_type.includes('joint') ? <Users className="h-4 w-4" /> : event.event_type.includes('declined') ? <ShieldAlert className="h-4 w-4" /> : <Check className="h-4 w-4" />}</span>
              <div className="min-w-0 flex-1"><p className="text-sm font-semibold text-[var(--ink)]">{event.actor_name} {event.title}</p>{event.detail && <p className="mt-1 truncate text-xs text-[var(--muted)]">{event.detail}</p>}<p className="mt-1 text-[11px] text-[var(--muted)]">{formatIndiaDateTime(event.created_at)} · {ageLabel(event.created_at)}</p><Link to={event.href} className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand-primary-active)]">View details <ChevronRight aria-hidden="true" className="h-3.5 w-3.5" /></Link></div>
              <div className="flex shrink-0 items-center gap-1"><button type="button" aria-label={event.read_at ? 'Mark as unread' : 'Mark as read'} title={event.read_at ? 'Mark unread' : 'Mark read'} onClick={() => void updateHistoryEvent(event, { read_at: event.read_at ? null : new Date().toISOString() })} className="grid h-8 w-8 place-items-center rounded-full text-[var(--muted)] hover:bg-[var(--surface-strong)]">{event.read_at ? <History className="h-4 w-4" /> : <CheckCheck className="h-4 w-4" />}</button><button type="button" aria-label="Dismiss history item" title="Dismiss" onClick={() => void updateHistoryEvent(event, { dismissed_at: new Date().toISOString() })} className="grid h-8 w-8 place-items-center rounded-full text-[var(--muted)] hover:bg-[var(--surface-strong)]"><Trash2 className="h-4 w-4" /></button></div>
              </article>)}
            </section>)}
            {!historyLoading && filteredHistory.length === 0 && !historyError && (history.length === 0 ? <div className="surface-panel rounded-3xl px-5 py-12 text-center"><span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-[var(--brand-tint)] text-[var(--brand-primary-active)]"><History className="h-5 w-5" /></span><h2 className="mt-4 text-base font-semibold">No recent decisions yet</h2><p className="mt-1 text-sm text-[var(--muted)]">Accepted or declined requests, repayments, and joint-account invitations will appear here.</p></div> : <div className="surface-panel rounded-2xl px-5 py-10 text-center"><Search className="mx-auto h-5 w-5 text-[var(--muted)]" /><h2 className="mt-3 text-sm font-semibold text-[var(--ink)]">No matching history</h2><p className="mt-1 text-xs text-[var(--muted)]">Try another search or switch the read status filter.</p></div>)}
          </div>
        )}
      </section>
    </div>
  )
}
