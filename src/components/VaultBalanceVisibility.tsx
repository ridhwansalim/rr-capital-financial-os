import {safeCaughtErrorMessage} from '../lib/safeErrorMessages'
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { App as CapacitorApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { Loader2, LockKeyhole } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { authenticateWithBiometrics, authenticateWithRegisteredWebAuthn, checkBiometricAvailability, isBiometricEnabledForOwner } from '../lib/biometrics'
import { hasAppPinConfigured, verifyAppPin } from '../lib/appPin'
import { supabase } from '../lib/supabase'
import '../styles/vault-visibility.css'

type VaultVisibility = {
  ownerId: string | null; group: boolean; revealed: boolean; busy: boolean; pinPrompt: boolean; error: string;
  reveal: () => Promise<void>; hide: () => void
}
const VaultVisibilityContext = createContext<VaultVisibility | null>(null)
type ViewGrant = { owner: string; view: string }
type RevealAttempt = { epoch: number; view: string }
export function useVaultBalanceVisibility() { return useContext(VaultVisibilityContext) }

/** One owner/view; use its configured lock. No reveal grants enter storage/cache. */
export function VaultBalanceVisibilityProvider({ ownerId, group = true, children }: { ownerId: string | null; group?: boolean; children: ReactNode }) {
  const location = useLocation()
  const view = `${location.key}:${location.pathname}:${location.search}`
  const viewRef = useRef(view)
  viewRef.current = view
  const [revealedFor, setRevealedFor] = useState<ViewGrant | null>(null)
  const [pinFor, setPinFor] = useState<ViewGrant | null>(null)
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const ownerRef = useRef(ownerId)
  ownerRef.current = ownerId
  const alive = useRef(false), epoch = useRef(0), working = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const nativePrompt = useRef(false)
  const pinInput = useRef<HTMLInputElement>(null), dialog = useRef<HTMLFormElement>(null), trigger = useRef<HTMLElement | null>(null)
  const dialogId = useId(), inputId = useId()
  const revealed = Boolean(ownerId && revealedFor?.owner === ownerId && revealedFor.view === view)
  const pinPrompt = Boolean(ownerId && pinFor?.owner === ownerId && pinFor.view === view)

  const hide = useCallback(() => {
    epoch.current++
    setRevealedFor(null); setPinFor(null); setPin(''); setError('')
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
  }, [])
  const current = (owner: string, attempt: RevealAttempt) => alive.current && ownerRef.current === owner && epoch.current === attempt.epoch && viewRef.current === attempt.view
  useEffect(() => {
    alive.current = true
    return () => { alive.current = false; epoch.current++; if (timer.current) clearTimeout(timer.current) }
  }, [])
  useEffect(() => { hide() }, [ownerId, location.key, location.pathname, location.search, hide])
  useEffect(() => {
    const background = () => {
      if (document.visibilityState === 'visible') return
      // Android's own biometric dialog can briefly background the WebView.
      // Balances are already hidden during verification; commit checks the
      // foreground state again after the OS check completes.
      if (nativePrompt.current) { setRevealedFor(null); return }
      hide()
    }
    document.addEventListener('visibilitychange', background)
    window.addEventListener('rr:workspace-locked', hide)
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user.id !== ownerRef.current) hide()
    })
    let disposed = false
    let listener: { remove: () => Promise<void> } | undefined
    if (Capacitor.isNativePlatform()) void CapacitorApp.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) { if (nativePrompt.current) setRevealedFor(null); else hide() }
    }).then(handle => { if (disposed) void handle.remove(); else listener = handle }).catch(() => undefined)
    return () => { disposed = true; document.removeEventListener('visibilitychange', background); window.removeEventListener('rr:workspace-locked', hide); subscription.unsubscribe(); void listener?.remove() }
  }, [hide])
  useEffect(() => {
    if (!revealed) return
    const activity = () => { if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(hide, 30_000) }
    activity()
    window.addEventListener('pointerdown', activity, true); window.addEventListener('keydown', activity, true); window.addEventListener('touchstart', activity, true)
    return () => { window.removeEventListener('pointerdown', activity, true); window.removeEventListener('keydown', activity, true); window.removeEventListener('touchstart', activity, true); if (timer.current) clearTimeout(timer.current) }
  }, [revealed, hide])

  const commit = async (owner: string, attempt: RevealAttempt) => {
    if (!current(owner, attempt)) return
    const { data, error: sessionError } = await supabase.auth.getSession()
    if (sessionError || !current(owner, attempt) || data.session?.user.id !== owner || document.visibilityState !== 'visible') return
    if (Capacitor.isNativePlatform()) {
      const state = await CapacitorApp.getState()
      if (!state.isActive || !current(owner, attempt)) return
    }
    setRevealedFor({owner,view:attempt.view}); setPinFor(null); setPin(''); setError('')
  }
  const reveal = async () => {
    const owner = ownerRef.current
    if (!owner || working.current) return
    working.current = true; setBusy(true); setError('')
    trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const attempt = {epoch:epoch.current,view:viewRef.current}
    const native = Capacitor.isNativePlatform()
    let identityVerified = false
    try {
      const [auth, profile] = await Promise.all([
        supabase.auth.getUser(),
        supabase.from('profiles').select('is_biometric_enabled,registered_devices').eq('id', owner).maybeSingle(),
      ])
      if (!current(owner, attempt)) return
      if (auth.error || auth.data.user?.id !== owner) throw new Error('Sign in again to reveal vault balances.')
      identityVerified = true
      if (profile.error) throw new Error('Could not verify your security settings. Please retry.')
      const pinConfigured = hasAppPinConfigured()
      const registered: unknown = profile.data?.registered_devices
      const credentials = Array.isArray(registered) ? registered.filter((device): device is {id:string} => Boolean(device && typeof device === 'object' && typeof device.id === 'string' && device.id)) : []
      const accountBiometrics = profile.data?.is_biometric_enabled === true
      // A configured PIN must not opt the user into phone biometrics. Check
      // the owner's actual biometric setting independently of the PIN.
      const nativeBiometrics = native && accountBiometrics ? await isBiometricEnabledForOwner(owner) : false
      const useBiometrics = native ? nativeBiometrics : accountBiometrics
      if (!current(owner, attempt)) return
      if (!pinConfigured && !accountBiometrics && !nativeBiometrics) {
        await commit(owner, attempt)
        return
      }
      if (pinConfigured && !useBiometrics) {
        setPinFor({owner,view:attempt.view})
        return
      }
      let deviceError = ''
      if (native) {
        try {
          if (!nativeBiometrics) throw new Error('Set an app PIN in Security settings to use a fallback on this device.')
          const available = await checkBiometricAvailability()
          if (!current(owner, attempt)) return
          if (!available.isAvailable || !available.isEnrolled) throw new Error('Set up fingerprint or face authentication on this device, or use an app PIN.')
          nativePrompt.current = true
          try { await authenticateWithBiometrics(group ? 'Reveal all your savings vault balances' : 'Reveal your savings vault balance', async () => {
            if (!pinConfigured || !hasAppPinConfigured() || !current(owner, attempt) || document.visibilityState !== 'visible') return false
            const [session, state] = await Promise.all([supabase.auth.getSession(), CapacitorApp.getState()])
            if (session.error || !current(owner, attempt) || session.data.session?.user.id !== owner || !state.isActive || document.visibilityState !== 'visible') return false
            setPinFor({owner,view:attempt.view})
            return true
          }) }
          finally { nativePrompt.current = false }
          await commit(owner, attempt)
          return
        } catch (cause) { deviceError = pinConfigured ? 'Biometric verification was cancelled, unavailable, or unsuccessful. Use your app PIN instead.' : safeCaughtErrorMessage(cause,'Device verification did not complete.') }
      } else {
        if (credentials.length) {
          try {
            await authenticateWithRegisteredWebAuthn('Reveal your savings vault balances', credentials)
            await commit(owner, attempt)
            return
          } catch (cause) { deviceError = pinConfigured ? 'Biometric verification was cancelled, unavailable, or unsuccessful. Use your app PIN instead.' : safeCaughtErrorMessage(cause,'Device verification did not complete.') }
        } else deviceError = 'This browser has no registered device authentication. Set it up in Security settings, or use your app PIN.'
      }
      if (!current(owner, attempt)) return
      if (native && !(await CapacitorApp.getState()).isActive) { hide(); return }
      if (!current(owner, attempt)) return
      if (pinConfigured) { setPinFor({owner,view:attempt.view}); setError(deviceError || 'Use your app PIN to continue.') }
      else setError(deviceError || 'Set up device authentication or an app PIN in Settings to reveal balances.')
    } catch (cause) {
      if (current(owner, attempt)) {
        // A settings/network failure must never bypass configured protection,
        // but an existing PIN remains a valid independent verification path.
        if (identityVerified && hasAppPinConfigured()) setPinFor({owner,view:attempt.view})
        setError(safeCaughtErrorMessage(cause,'Could not verify your settings. Balances remain hidden.'))
      }
    } finally {
      working.current = false
      if (alive.current) setBusy(false)
    }
  }
  const submitPin = async (value: string) => {
    if (!/^\d{4}$/.test(value)) return
    const owner = ownerRef.current
    if (!owner || pinFor?.owner !== owner || pinFor.view !== viewRef.current || working.current) return
    working.current = true; setBusy(true); setError('')
    const attempt = {epoch:epoch.current,view:viewRef.current}
    try {
      const valid = await verifyAppPin(value)
      if (!current(owner, attempt)) return
      setPin('')
      if (valid) await commit(owner, attempt)
      else setError('Incorrect or temporarily locked PIN. Try again.')
    } catch { if (current(owner, attempt)) setError('Could not verify the PIN. Please retry.') }
    finally { working.current = false; if (alive.current) setBusy(false) }
  }
  useEffect(() => {
    if (!pinPrompt) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    pinInput.current?.focus()
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); hide(); return }
      if (event.key !== 'Tab') return
      const controls = [...(dialog.current?.querySelectorAll<HTMLElement>('input,button:not(:disabled),a[href]') || [])]
      const first = controls[0], last = controls[controls.length - 1]
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
    }
    document.addEventListener('keydown', keyboard)
    return () => { document.body.style.overflow = previousOverflow; document.removeEventListener('keydown', keyboard); if (trigger.current?.isConnected) trigger.current.focus({preventScroll:true}) }
  }, [pinPrompt, hide])

  return <VaultVisibilityContext.Provider value={{ownerId,group,revealed,busy,pinPrompt,error,reveal,hide}}>{children}{pinPrompt && createPortal(
    <div className="vault-verification-overlay" onMouseDown={event => { if (event.target === event.currentTarget) hide() }}>
      <form ref={dialog} role="dialog" aria-modal="true" aria-labelledby={dialogId} onSubmit={event => { event.preventDefault(); void submitPin(pin) }} className="vault-verification-dialog">
        <div className="vault-verification-title"><LockKeyhole aria-hidden="true" /><h2 id={dialogId}>Verify to reveal {group ? 'all balances' : 'balance'}</h2></div>
        <p>Enter your app PIN to reveal {group ? 'all vault balances' : 'this balance'}. Your PIN is checked automatically after four digits.</p>
        {!Capacitor.isNativePlatform() && <Link to="/settings#settings-security" className="vault-verification-setup">Set up device authentication</Link>}
        <label htmlFor={inputId}>4-digit app PIN</label><input ref={pinInput} id={inputId} type="password" disabled={busy} inputMode="numeric" autoComplete="off" pattern="[0-9]{4}" maxLength={4} value={pin} onChange={event => { if (working.current) return; const value = event.target.value.replace(/\D/g, '').slice(0,4); setPin(value); setError(''); if (value.length === 4) void submitPin(value) }} />
        {error && <p role="alert" className="vault-verification-error">{error}</p>}
        <div className="vault-verification-footer"><button type="button" onClick={hide}>Cancel</button><span role="status" className="vault-visibility-pending">{busy ? <><Loader2 className="animate-spin" aria-hidden="true" />Checking...</> : 'Enter four digits'}</span></div>
      </form>
    </div>, document.body)}</VaultVisibilityContext.Provider>
}

/** Feedback only: the eye beside any balance is the single reveal/hide entry. */
export function VaultBalanceStatus() {
  const scope = useVaultBalanceVisibility()
  if (!scope || (!scope.busy && (!scope.error || scope.pinPrompt))) return null
  return <div className="vault-visibility-control" role="status">{scope.busy ? <span className="vault-visibility-pending"><Loader2 className="animate-spin" aria-hidden="true" />Verifying...</span> : <p className="vault-visibility-error">{scope.error} <Link to="/settings#settings-security">Security settings</Link></p>}</div>
}
