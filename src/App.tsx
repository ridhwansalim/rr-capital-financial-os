import { lazy, Suspense, useEffect, useState } from 'react'
import { BrowserRouter as Router, Routes, Route, Navigate, useNavigate } from 'react-router-dom'
import { App as CapacitorApp } from '@capacitor/app'
import { Browser } from '@capacitor/browser'
import { Capacitor } from '@capacitor/core'
import { ThemeProvider } from './components/ThemeProvider'
import { AutoLockProvider } from './components/AutoLockProvider'
import ProtectedRoute from './components/ProtectedRoute'
import Layout from './components/Layout'
import ReloadPrompt from './components/ReloadPrompt'
import ScrollToTop from './components/ScrollToTop'
import PageMotion from './components/motion/PageMotion'
import { AUTH_ROUTE, ROUTE_COMPONENT_LOADERS, ROUTE_REGISTRY } from './lib/routeRegistry'
import { supabase } from './lib/supabase'
import { useParsedTransactionSuggestions } from './lib/parsedTransactionSuggestions'
import { handleAuthDeepLink } from './lib/nativeOAuthCallback'
import { checkAndroidApkUpdate, downloadAndInstallAndroidApk, type ApkUpdateManifest } from './services/appUpdateService'

// Load only the active screen immediately; keep the established route and layout flow.
const Auth = lazy(() => import('./screens/Auth'))
const FeatureRoute = lazy(() => import('./components/FeatureRoute'))
const ROUTE_COMPONENTS = Object.fromEntries(Object.entries(ROUTE_COMPONENT_LOADERS).map(([path, loader]) => [path, lazy(loader)]))

function ScreenLoading() {
  return <div className="app-loading-state min-h-[58vh] px-6 flex items-center justify-center text-sm text-slate-400" role="status" aria-live="polite" aria-busy="true">
    <div className="w-full max-w-2xl">
      <div className="flex items-center gap-3 mb-8">
        <span className="app-loading-mark"><span /></span>
        <div><p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent-400">RR Capital</p><p className="mt-1 text-xs text-slate-500">Preparing your workspace</p></div>
      </div>
      <div className="h-7 w-48 rounded-lg bg-white/10 app-loading-shimmer" />
      <div className="mt-3 h-4 w-72 max-w-full rounded bg-white/5 app-loading-shimmer" />
      <div className="mt-8 grid grid-cols-1 sm:grid-cols-3 gap-3">
        {[0, 1, 2].map(item => <div key={item} className="h-24 rounded-2xl border border-white/10 bg-white/5 p-4"><div className="h-3 w-20 rounded bg-white/10 app-loading-shimmer" /><div className="mt-5 h-5 w-32 max-w-full rounded bg-white/10 app-loading-shimmer" /></div>)}
      </div>
    </div>
  </div>
}

function LiquidToggleFilters() {
  return (
    <svg aria-hidden="true" className="liquid-toggle-filters" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <filter id="liquid-goo">
          <feGaussianBlur in="SourceGraphic" stdDeviation="1.5" result="blur" />
          <feColorMatrix in="blur" type="matrix" values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 16 -10" result="goo" />
          <feComposite in="goo" operator="atop" />
        </filter>
        <filter id="liquid-remove-black" colorInterpolationFilters="sRGB">
          <feColorMatrix type="matrix" values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 -255 -255 -255 0 1" result="black-pixels" />
          <feMorphology in="black-pixels" operator="dilate" radius="0.5" result="smoothed" />
          <feComposite in="SourceGraphic" in2="smoothed" operator="out" />
        </filter>
      </defs>
    </svg>
  )
}

function OAuthDeepLinkHandler() {
  const navigate = useNavigate()

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    let disposed = false
    const dependencies = {
      closeBrowser: () => Browser.close(),
      setSession: (tokens: { access_token: string; refresh_token: string }) => supabase.auth.setSession(tokens),
      exchangeCode: (code: string) => supabase.auth.exchangeCodeForSession(code),
      onStarted: () => window.dispatchEvent(new CustomEvent('rr-native-auth-started')),
      onComplete: (detail: { success: boolean; error?: string }) => {
        window.dispatchEvent(new CustomEvent('rr-native-auth-complete', { detail }))
        if (detail.success && !disposed) navigate('/', { replace: true })
        if (!detail.success && !disposed) navigate('/auth?oauth_error=1', { replace: true })
      },
    }

    const listener = CapacitorApp.addListener('appUrlOpen', ({ url }) => { void handleAuthDeepLink(url, dependencies) })
    void CapacitorApp.getLaunchUrl().then(result => {
      if (result?.url) void handleAuthDeepLink(result.url, dependencies)
    }).catch(() => undefined)
    return () => { disposed = true; void listener.then(handle => handle.remove()) }
  }, [navigate])

  return null
}

function NativeUpdateBootstrap() {
  useEffect(() => {
    const isNative = Capacitor.isNativePlatform()
    if (isNative) {
      const launch = Number(localStorage.getItem('rr-capital-launch-number') || 0) + 1
      localStorage.setItem('rr-capital-launch-number', String(launch))
      if (Capacitor.getPlatform() === 'android') {
        void checkAndroidApkUpdate().then(check => {
          if (!check?.updateAvailable || !check.manifest) return
          if (Number(sessionStorage.getItem('rr-capital-apk-dismissed-launch')) === launch) return
          window.dispatchEvent(new CustomEvent('rr:android-apk-update', { detail: { ...check, launch } }))
        }).catch(() => undefined)
      }
      return
    }
    // Keep a fresh release snapshot available to Settings without delaying app startup.
    void fetch('/version.json', { cache: 'no-store' })
      .then(async response => {
        if (!response.ok) return
        const manifest = await response.json() as Record<string, unknown>
        if (typeof manifest.version === 'string' && Number.isSafeInteger(manifest.build)) {
          const checkedAt = new Date().toISOString()
          localStorage.setItem('rr-capital-remote-version-manifest', JSON.stringify(manifest))
          localStorage.setItem('rr-capital-remote-version-checked-at', checkedAt)
          window.dispatchEvent(new CustomEvent('rr:version-manifest', { detail: { manifest, checkedAt } }))
        }
      })
      .catch(() => undefined)

  }, [])

  return null
}

function AndroidApkUpdatePrompt() {
  const [manifest, setManifest] = useState<ApkUpdateManifest | null>(null)
  const [launch, setLaunch] = useState(0)
  const [currentVersion, setCurrentVersion] = useState('')
  const [currentBuild, setCurrentBuild] = useState(0)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')

  useEffect(() => {
    if (Capacitor.getPlatform() !== 'android') return
    const show = (event: Event) => {
      const detail = (event as CustomEvent<{ manifest?: ApkUpdateManifest; launch?: number; currentVersion?: string; currentBuild?: number }>).detail
      if (detail?.manifest) {
        setManifest(detail.manifest)
        setLaunch(detail.launch || 0)
        setCurrentVersion(detail.currentVersion || '')
        setCurrentBuild(detail.currentBuild || 0)
        setStatus('')
      }
    }
    window.addEventListener('rr:android-apk-update', show)
    return () => window.removeEventListener('rr:android-apk-update', show)
  }, [])

  if (Capacitor.getPlatform() !== 'android' || !manifest) return null
  const later = () => {
    sessionStorage.setItem('rr-capital-apk-dismissed-launch', String(launch))
    setManifest(null)
  }
  const update = async () => {
    setBusy(true)
    setStatus('Opening Android APK download...')
    try {
      await downloadAndInstallAndroidApk(manifest)
      setStatus('APK opened in Android. Complete the download, then tap the downloaded file to install.')
    } catch {
      setStatus('Could not download the update. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  return <div className="fixed inset-0 z-[300] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" role="presentation">
    <section role="dialog" aria-modal="true" aria-labelledby="android-apk-update-title" className="w-full max-w-md rounded-3xl border border-[var(--line)] bg-[var(--app-panel-strong)] p-6 text-[var(--ink)] shadow-2xl">
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--brand-primary-active)]">Android app update</p>
      <h2 id="android-apk-update-title" className="mt-2 text-xl font-bold">RR Capital {manifest.version} is available</h2>
      <p className="mt-2 text-sm text-[var(--muted)]">Current {currentVersion} ({currentBuild}) · New {manifest.version} ({manifest.buildNumber})</p>
      <p className="mt-4 whitespace-pre-wrap text-sm leading-6 text-[var(--muted)]">{manifest.releaseNotes}</p>
      {status && <p role="status" aria-live="polite" className="mt-4 rounded-xl bg-[var(--surface-soft)] p-3 text-sm text-[var(--muted)]">{status}</p>}
      <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" onClick={later} disabled={busy} className="min-h-11 rounded-xl border border-[var(--line)] px-4 text-sm font-semibold disabled:opacity-50">Later</button>
        <button type="button" onClick={() => void update()} disabled={busy} className="min-h-11 rounded-xl bg-[var(--brand-primary)] px-4 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Preparing update…' : 'Download & Update Now'}</button>
      </div>
    </section>
  </div>
}

function ParsedSuggestionBootstrap() {
  useParsedTransactionSuggestions()
  return null
}

export default function App() {
  return (
    <ThemeProvider>
      <AutoLockProvider>
        <LiquidToggleFilters />
        <Router>
          <ScrollToTop />
          <PageMotion />
          <OAuthDeepLinkHandler />
          <NativeUpdateBootstrap />
          <AndroidApkUpdatePrompt />
          {!Capacitor.isNativePlatform() && <ReloadPrompt />}
            <Routes>
              {/* Public Route */}
              <Route path={AUTH_ROUTE.path} element={<Suspense fallback={<ScreenLoading />}><Auth /></Suspense>} />
              <Route path="/auth/callback" element={<Suspense fallback={<ScreenLoading />}><Auth /></Suspense>} />

              {/* Protected Application Routes */}
              <Route path="/*" element={
                <ProtectedRoute>
                  <Layout>
                    <ParsedSuggestionBootstrap />
                    <Suspense fallback={<ScreenLoading />}>
                    <Routes>
                      {ROUTE_REGISTRY.map(route => {
                        const Screen = ROUTE_COMPONENTS[route.path]
                        const screen = <Screen />
                        return <Route key={route.path} path={route.path} element={route.optionalFeature
                          ? <FeatureRoute feature={route.optionalFeature}>{screen}</FeatureRoute>
                          : screen} />
                      })}
                      <Route path="*" element={<Navigate to="/" replace state={{ routeNotice: 'That page does not exist. You are back on the Dashboard.' }} />} />
                    </Routes>
                    </Suspense>
                  </Layout>
                </ProtectedRoute>
              } />
            </Routes>
        </Router>
      </AutoLockProvider>
    </ThemeProvider>
  )
}
