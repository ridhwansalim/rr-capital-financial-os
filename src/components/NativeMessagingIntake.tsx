import { useCallback, useEffect, useState } from 'react'
import { App } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { MessageSquareText, Loader2, ChevronRight } from 'lucide-react'
import LiquidSwitch from './ui/LiquidSwitch'
import { MessagingIntake } from '../lib/messagingIntake'
import { Link, useNavigate } from 'react-router-dom'
import { useParsedTransactionSuggestions } from '../lib/parsedTransactionSuggestions'

export default function NativeMessagingIntake() {
  const [smsAllowed, setSmsAllowed] = useState(false)
  const [smsEnabled, setSmsEnabled] = useState(false)
  const [notificationsAllowed, setNotificationsAllowed] = useState(false)
  const [notificationsEnabled, setNotificationsEnabled] = useState(false)
  const [reviewNotificationsAllowed, setReviewNotificationsAllowed] = useState(false)
  const [reviewNotificationsEnabled, setReviewNotificationsEnabled] = useState(false)
  const { items: candidates } = useParsedTransactionSuggestions()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const native = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android'

  const refresh = useCallback(async () => {
    if (!native) return
    try {
      const [sms, notifications, reviewNotifications] = await Promise.all([
        MessagingIntake.checkSmsPermissions(),
        MessagingIntake.checkNotificationAccess(),
        MessagingIntake.checkNotificationPermission(),
      ])
      setSmsAllowed(sms.granted)
      setSmsEnabled(sms.enabled)
      setNotificationsAllowed(notifications.granted)
      setNotificationsEnabled(notifications.enabled)
      setReviewNotificationsAllowed(reviewNotifications.granted)
      setReviewNotificationsEnabled(reviewNotifications.enabled)
    } catch { /* Native bridge may not be available until the next installed APK. */ }
  }, [native])

  useEffect(() => {
    if (!native) return
    const refreshTimer = window.setTimeout(() => void refresh(), 0)
    const listener = App.addListener('appStateChange', ({ isActive }) => { if (isActive) void refresh() })
    return () => {
      window.clearTimeout(refreshTimer)
      void listener.then(handle => handle.remove())
    }
  }, [native, refresh])

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('review') !== 'pending') return
    navigate('/notifications?review=pending', { replace: true })
  }, [navigate])

  const setSmsCapture = async (enabled: boolean) => {
    setBusy(true)
    try {
      if (!enabled) { await MessagingIntake.setSmsCaptureEnabled({ enabled: false }); setSmsEnabled(false); return }
      const result = smsAllowed ? { granted: true } : await MessagingIntake.requestSmsPermissions()
      setSmsAllowed(result.granted)
      if (result.granted) { await MessagingIntake.setSmsCaptureEnabled({ enabled: true }); setSmsEnabled(true) }
    }
    finally { setBusy(false) }
  }

  const setNotificationCapture = async (enabled: boolean) => {
    await MessagingIntake.setNotificationCaptureEnabled({ enabled })
    setNotificationsEnabled(enabled)
    if (enabled && !notificationsAllowed) window.setTimeout(() => void refresh(), 800)
  }

  const setReviewNotificationOptIn = async (enabled: boolean) => {
    if (!enabled) {
      await MessagingIntake.setReviewNotificationsEnabled({ enabled: false })
      setReviewNotificationsEnabled(false)
      return
    }
    const result = reviewNotificationsAllowed
      ? { granted: true }
      : await MessagingIntake.requestNotificationPermission()
    setReviewNotificationsAllowed(result.granted)
    if (result.granted) {
      await MessagingIntake.setReviewNotificationsEnabled({ enabled: true })
      setReviewNotificationsEnabled(true)
    }
  }

  if (!native) return null
  return (
    <section id="bank-message-capture" tabIndex={-1} className="surface-panel scroll-mt-24 rounded-3xl p-6 md:p-8" aria-labelledby="native-message-intake-title">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[var(--brand-tint)] text-[var(--brand-primary-active)]"><MessageSquareText className="h-5 w-5" /></span>
        <div><h2 id="native-message-intake-title" className="text-xl font-bold">Bank message capture</h2><p className="mt-1 text-sm text-[var(--muted)]">Optional Android tools parse bank SMS or notifications on this device. Only parsed transaction summaries sync to your account for review in Notifications. Raw message text is not retained or uploaded.</p></div>
      </div>

      <div className="mt-5 grid gap-3 md:grid-cols-2">
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--line)] bg-[var(--surface-soft)] p-4">
          <div><h3 className="text-sm font-semibold text-[var(--ink)]">Bank SMS parsing</h3><p className="mt-1 text-xs text-[var(--muted)]">Android asks for SMS access only when enabled.</p></div>
          {busy ? <Loader2 className="h-5 w-5 animate-spin text-[var(--muted)]" /> : <LiquidSwitch size="sm" label="Bank SMS parsing" checked={smsAllowed && smsEnabled} onCheckedChange={enabled => void setSmsCapture(enabled)} />}
        </div>
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--line)] bg-[var(--surface-soft)] p-4">
          <div><h3 className="text-sm font-semibold text-[var(--ink)]">Transaction notifications</h3><p className="mt-1 text-xs text-[var(--muted)]">Android opens its notification-access settings; you choose whether to enable it.</p></div>
          <div className="flex items-center gap-2"><span className="text-[10px] text-[var(--muted)]">{notificationsAllowed ? 'System access on' : 'System access needed'}</span><LiquidSwitch size="sm" label="Transaction notification parsing" checked={notificationsAllowed && notificationsEnabled} onCheckedChange={enabled => void setNotificationCapture(enabled)} /></div>
        </div>
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--line)] bg-[var(--surface-soft)] p-4">
          <div><h3 className="text-sm font-semibold text-[var(--ink)]">Ongoing transaction review notification</h3><p className="mt-1 text-xs text-[var(--muted)]">Android 13+ asks for notification permission. Tapping it opens Notifications → Approvals.</p></div>
          <div className="flex items-center gap-2"><span className="text-[10px] text-[var(--muted)]">{reviewNotificationsAllowed ? 'Permission on' : 'Permission needed'}</span><LiquidSwitch size="sm" label="Ongoing transaction review notification" checked={reviewNotificationsAllowed && reviewNotificationsEnabled} onCheckedChange={enabled => void setReviewNotificationOptIn(enabled)} /></div>
        </div>
      </div>

      <Link to="/notifications?review=pending" className="mt-5 flex min-h-12 items-center justify-between gap-3 rounded-2xl border border-[var(--line)] bg-[var(--surface-soft)] px-4 py-3 text-sm font-semibold text-[var(--ink)]">
        <span>Review in Notifications{candidates.length ? ` · ${candidates.length} pending` : ''}</span><ChevronRight className="h-4 w-4 shrink-0 text-[var(--muted)]" />
      </Link>
    </section>
  )
}
