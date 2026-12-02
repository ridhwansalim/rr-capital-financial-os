import { Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ArrowRight, Check, Loader2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { storeAppPin } from '../lib/appPin'
import { ROUTE_REGISTRY } from '../lib/routeRegistry'
import { useTheme, type ThemeMode } from './ThemeProvider'
import { safeCaughtErrorMessage } from '../lib/safeErrorMessages'
import type { NavbarLayoutPreferences } from '../lib/workspaceLayout'
import AppSelect from './ui/AppSelect'
import LiquidGlassSwitcher from './ui/LiquidGlassSwitcher'
import { liquidGlassItemProps } from './ui/liquidGlassSwitcherItem'
import lightLogo from '../assets/brand/rr-icon-transparent.svg'
import darkLogo from '../assets/brand/rr-icon-inverted-white.svg'
import './initial-setup.css'

type SetupProfile = {
  username: string | null; full_name: string | null; theme_mode: ThemeMode;
  navbar_layout: NavbarLayoutPreferences; onboarding_version: number; onboarding_completed_at: string | null
}
const steps = ['Profile', 'Appearance', 'Security', 'Navigation']
const defaultLayout = { mobileSelectedUrls: ['/ledger', '/chittis'], desktopSelectedUrls: ['/ledger', '/calendar', '/chittis'] }
const routes = ROUTE_REGISTRY.filter(route => route.path !== '/' && route.path !== '/settings' && !route.utility && !route.optionalFeature)
const usernamePattern = /^[a-z0-9_]{3,24}$/

export default function InitialSetupGate({ ownerId, children }: { ownerId: string; children: ReactNode }) {
  const [profile, setProfile] = useState<SetupProfile | null>(null)
  const [ready, setReady] = useState(false), [loadError, setLoadError] = useState(false), [attempt, setAttempt] = useState(0)
  const cacheKey = `rr:initial-setup:1:${ownerId}`
  useEffect(() => {
    const reset = (event: Event) => {
      if ((event as CustomEvent<{ ownerId: string }>).detail?.ownerId !== ownerId) return
      localStorage.removeItem(cacheKey)
      setReady(false); setProfile(null); setAttempt(value => value + 1)
    }
    window.addEventListener('rr:profile-reset', reset)
    return () => window.removeEventListener('rr:profile-reset', reset)
  }, [ownerId, cacheKey])
  useEffect(() => {
    let active = true
    setLoadError(false)
    void (async () => {
      try {
        const response = await supabase.from('profiles').select('username,full_name,theme_mode,navbar_layout,onboarding_version,onboarding_completed_at').eq('id', ownerId).abortSignal(AbortSignal.timeout(10000)).single()
        if (response.error || !response.data) throw response.error || new Error('Profile unavailable')
        if (!active) return
        const value = response.data as SetupProfile
        if (value.onboarding_version >= 1 && value.onboarding_completed_at && value.username) {
          localStorage.setItem(cacheKey, localStorage.getItem(`rr:profile-reset-applied:${ownerId}`) || 'complete')
          setReady(true)
        } else { localStorage.removeItem(cacheKey); setProfile(value) }
      } catch {
        if (!active) return
        const cached = localStorage.getItem(cacheKey)
        if (cached && cached === (localStorage.getItem(`rr:profile-reset-applied:${ownerId}`) || 'complete')) setReady(true)
        else setLoadError(true)
      }
    })()
    return () => { active = false }
  }, [ownerId, attempt, cacheKey])
  if (ready) return <Suspense fallback={<main className="initial-setup-screen"><p role="status">Opening your workspace...</p></main>}>{children}</Suspense>
  if (profile) return <InitialSetup key={ownerId} ownerId={ownerId} profile={profile} onComplete={() => {
    localStorage.setItem(cacheKey, localStorage.getItem(`rr:profile-reset-applied:${ownerId}`) || 'complete')
    setReady(true)
  }} />
  return <main className="initial-setup-screen"><section className="initial-setup-card" aria-live="polite">
    <h1>{loadError ? 'Could not load your setup' : 'Opening your workspace'}</h1>
    {loadError ? <><p>Check your connection and try again.</p><button type="button" className="initial-primary" onClick={() => setAttempt(value => value + 1)}>Try again</button><button type="button" onClick={() => void supabase.auth.signOut()}>Sign out</button></> : <Loader2 className="animate-spin" aria-label="Loading setup" />}
  </section></main>
}

function InitialSetup({ ownerId, profile, onComplete }: { ownerId: string; profile: SetupProfile; onComplete: () => void }) {
  const { themeMode, setTheme } = useTheme()
  const [step, setStep] = useState(0), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const [username, setUsername] = useState(profile.username || ''), [fullName, setFullName] = useState(profile.full_name || '')
  const [availability, setAvailability] = useState<'idle' | 'checking' | 'available' | 'taken' | 'error'>('idle')
  const [security, setSecurity] = useState<'off' | 'on' | null>(null), [minutes, setMinutes] = useState('3')
  const [pin, setPin] = useState(''), [confirmation, setConfirmation] = useState('')
  const [layout, setLayout] = useState<NavbarLayoutPreferences>(profile.navbar_layout || defaultLayout)
  const [viewport, setViewport] = useState<'mobile' | 'desktop'>(matchMedia('(max-width:767px)').matches ? 'mobile' : 'desktop')
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus({ preventScroll: true }) }, [step])
  useEffect(() => {
    let active = true
    setAvailability('idle')
    if (!usernamePattern.test(username)) return
    setAvailability('checking')
    const timer = setTimeout(() => {
      void supabase.rpc('check_username_available', { p_username: username }).then(({ data, error: queryError }) => {
        if (active) setAvailability(queryError ? 'error' : data === true ? 'available' : 'taken')
      }, () => { if (active) setAvailability('error') })
    }, 300)
    return () => { active = false; clearTimeout(timer) }
  }, [username])
  const valid = step === 0 ? availability === 'available' : step === 2 ? security === 'off' || (security === 'on' && /^\d{4}$/.test(pin) && pin === confirmation) : true
  const key = viewport === 'mobile' ? 'mobileSelectedUrls' : 'desktopSelectedUrls'
  const limit = viewport === 'mobile' ? 3 : 10
  const selected = layout[key]
  const changeStep = (next: number) => { setError(''); setStep(next) }
  const move = (path: string, direction: -1 | 1) => setLayout(current => {
    const values = [...current[key]], from = values.indexOf(path), to = from + direction
    if (from < 0 || to < 0 || to >= values.length) return current
    ;[values[from], values[to]] = [values[to], values[from]]
    return { ...current, [key]: values }
  })
  const submit = async () => {
    setBusy(true); setError('')
    try {
      const current = await supabase.auth.getSession()
      if (current.data.session?.user.id !== ownerId) throw new Error('Your session changed. Sign in again.')
      if (security === null || (security === 'on' && (!/^\d{4}$/.test(pin) || pin !== confirmation))) { changeStep(2); throw new Error('Choose your security preference.') }
      if (security === 'on') await storeAppPin(pin)
      const verified = await supabase.auth.getSession()
      if (verified.data.session?.user.id !== ownerId) throw new Error('Your session changed. Sign in again.')
      const result = await supabase.rpc('complete_initial_setup', { p_username: username, p_full_name: fullName.trim(), p_theme_mode: themeMode, p_navbar_layout: { mobileSelectedUrls: layout.mobileSelectedUrls, desktopSelectedUrls: layout.desktopSelectedUrls }, p_autolock_minutes: security === 'off' ? 0 : Number(minutes) })
      if (result.error) {
        if (result.error.code === '23505') { changeStep(0); throw new Error('That username is already in use. Choose another.') }
        throw result.error
      }
      localStorage.setItem('financial_os_autolock', String(security === 'on'))
      localStorage.setItem('financial_os_lock_time', minutes)
      localStorage.setItem('financial_os_last_active', String(Date.now()))
      setPin(''); setConfirmation(''); onComplete()
    } catch (cause) { setError(safeCaughtErrorMessage(cause, 'Could not finish setup. Check your connection and try again.')) }
    finally { setBusy(false) }
  }
  return <main className="initial-setup-screen">
    <header className="initial-setup-brand"><div className="initial-setup-identity"><img src={themeMode === 'dark' ? darkLogo : lightLogo} alt="" /><span>RR Capital</span></div><button type="button" disabled={busy} onClick={() => void supabase.auth.signOut()}>Sign out</button></header>
    <section className="initial-setup-card" aria-label="Initial account setup">
      <ol className="initial-steps" aria-label="Setup progress">{steps.map((name, index) => <li key={name} aria-current={step === index ? 'step' : undefined} data-complete={step > index}><span>{step > index ? <Check size={14} /> : index + 1}</span><span>{name}</span></li>)}</ol>
      <h1 ref={heading} tabIndex={-1}>{['Choose your username', 'Choose appearance', 'Set up autolock', 'Choose your shortcuts'][step]}</h1>
      <form onSubmit={event => { event.preventDefault(); if (!valid || busy) return; if (step < 3) changeStep(step + 1); else void submit() }}>
        <fieldset disabled={busy} className="initial-fields">
          {step === 0 && <>
            <label htmlFor="setup-username">Username</label><input id="setup-username" autoComplete="username" value={username} maxLength={24} aria-describedby="setup-username-status" onChange={event => setUsername(event.target.value.toLowerCase().replace(/^@/, ''))} spellCheck={false} required />
            <p id="setup-username-status" role="status" className="initial-help">{!usernamePattern.test(username) ? '3–24 letters, numbers or underscores.' : availability === 'available' ? 'Available' : availability === 'taken' ? 'Already in use. Try another.' : availability === 'error' ? 'Could not check this username. Edit it to retry.' : 'Checking availability...'}</p>
            <label htmlFor="setup-name">Display name <span className="initial-optional">optional</span></label><input id="setup-name" autoComplete="name" value={fullName} maxLength={80} onChange={event => setFullName(event.target.value)} />
          </>}
          {step === 1 && <LiquidGlassSwitcher activeKey={themeMode} label="Appearance" className="initial-choice">{(['light','dark'] as const).map(mode => <button key={mode} type="button" aria-pressed={themeMode === mode} onClick={() => setTheme(mode)} {...liquidGlassItemProps(mode, themeMode === mode, 'initial-choice-option')}>{mode === 'light' ? 'Light' : 'Dark'}</button>)}</LiquidGlassSwitcher>}
          {step === 2 && <>
            <div className="initial-security-options" role="radiogroup" aria-label="Autolock preference">{(['on','off'] as const).map(value => <label key={value}><input type="radio" name="autolock" value={value} checked={security === value} onChange={() => setSecurity(value)} /><span>{value === 'on' ? 'Use PIN and autolock' : 'Keep autolock off'}</span></label>)}</div>
            {security === 'on' && <>
              <label htmlFor="setup-lock-time">Lock after inactivity</label><AppSelect id="setup-lock-time" value={minutes} onChange={event => setMinutes(event.target.value)}>{[1,3,5,10,15,30].map(value => <option key={value} value={value}>{value} {value === 1 ? 'minute' : 'minutes'}</option>)}</AppSelect>
              <div className="initial-pin-row"><div><label htmlFor="setup-pin">Four-digit PIN</label><input id="setup-pin" type="password" inputMode="numeric" autoComplete="new-password" maxLength={4} value={pin} onChange={event => setPin(event.target.value.replace(/\D/g,''))} /></div><div><label htmlFor="setup-pin-confirm">Confirm PIN</label><input id="setup-pin-confirm" type="password" inputMode="numeric" autoComplete="new-password" maxLength={4} value={confirmation} onChange={event => setConfirmation(event.target.value.replace(/\D/g,''))} /></div></div>
              <p className="initial-help">Your PIN stays on this device. Biometrics can be added later in Settings.</p>
            </>}
          </>}
          {step === 3 && <>
            <LiquidGlassSwitcher activeKey={viewport} label="Customize navigation for" className="initial-choice">{(['mobile','desktop'] as const).map(value => <button key={value} type="button" aria-pressed={viewport === value} onClick={() => setViewport(value)} {...liquidGlassItemProps(value, viewport === value, 'initial-choice-option')}>{value === 'mobile' ? 'Mobile' : 'Desktop'}</button>)}</LiquidGlassSwitcher>
            <p className="initial-help">{selected.length} of {limit} shortcuts. Dashboard and the full page menu stay available.</p>
            {selected.length > 0 && <ol className="initial-selected" aria-label="Shortcut order">{selected.map((path, index) => <li key={path}><span>{routes.find(route => route.path === path)?.title || path}</span><button type="button" aria-label={`Move ${path} up`} disabled={index === 0} onClick={() => move(path,-1)}><ArrowUp size={15}/></button><button type="button" aria-label={`Move ${path} down`} disabled={index === selected.length - 1} onClick={() => move(path,1)}><ArrowDown size={15}/></button></li>)}</ol>}
            <div className="initial-route-options">{routes.map(route => <label key={route.path}><input type="checkbox" checked={selected.includes(route.path)} disabled={!selected.includes(route.path) && selected.length >= limit} onChange={event => setLayout(current => ({ ...current, [key]: event.target.checked ? [...current[key],route.path] : current[key].filter(path => path !== route.path) }))} /><route.icon size={17} aria-hidden="true"/><span>{route.title}</span></label>)}</div>
          </>}
        </fieldset>
        {error && <p role="alert" className="initial-error">{error}</p>}
        <footer className="initial-actions">{step > 0 && <button type="button" disabled={busy} onClick={() => changeStep(step - 1)}>Back</button>}<button className="initial-primary" type="submit" disabled={!valid || busy}>{busy ? <Loader2 size={17} className="animate-spin" /> : step === 3 ? 'Finish setup' : <>Continue <ArrowRight size={17}/></>}</button></footer>
      </form>
    </section>
  </main>
}
