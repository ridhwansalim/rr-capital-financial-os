import AIConnectionsPanel from '../components/AIConnectionsPanel'
import SettingsWorkspace, { SettingsPanel } from '../components/SettingsWorkspace'
import AppSelect from '../components/ui/AppSelect'
import { registerBrowserPasskey, uniqueRegisteredCredentials } from '../lib/webauthn'
import FinancialModal from '../components/ui/FinancialModal'
import ModalChangeText from '../components/ui/ModalChangeText'
import React, { useState, useEffect, useRef, useCallback, useLayoutEffect } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate } from 'react-router-dom'
import { Settings as SettingsIcon, Search, User, Key, Lock, RotateCcw, Trash2, Loader2, Palette, Bot, Info, Fingerprint, Plus, Laptop, Smartphone, LogOut, Sun, Moon, RefreshCw, Download, ArrowLeftRight, ArrowRight, ArrowUp, ArrowDown, Check } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { formatIndiaDate } from '../lib/financeDate'
import { normalizeThemeMode, useTheme } from '../components/ThemeProvider'
import { useModalBack } from '../lib/useModalBack'
import { hasAppPinConfigured, migrateLegacyAppPin, removeAppPin, storeAppPin } from '../lib/appPin'
import { setOptionalFeature, useOptionalFeatures } from '../lib/optionalFeatures'
import { safeCaughtErrorMessage } from '../lib/safeErrorMessages'
import { isGuidedHelpEnabled, replayGuidance, setGuidedHelpEnabled } from '../lib/guidedHelp'
import PageHeader from '../components/PageHeader'
import { currentRelease, type ReleaseNotes } from '../lib/releaseNotes'
import LiquidSwitch from '../components/ui/LiquidSwitch'
import LiquidGlassSwitcher from '../components/ui/LiquidGlassSwitcher'
import { getCapBounds } from '../components/ui/liquidGlassCapGeometry'
import { liquidGlassItemProps } from '../components/ui/liquidGlassSwitcherItem'
import { ROUTE_REGISTRY, SETTINGS_GROUPS } from '../lib/routeRegistry'
import { useWorkspaceLayoutContext } from '../lib/workspaceLayoutContext'
import NativeMessagingIntake from '../components/NativeMessagingIntake'
import { Capacitor } from '@capacitor/core'
import { App as CapacitorApp } from '@capacitor/app'
import { checkAndroidApkUpdate, downloadAndInstallAndroidApk, type ApkUpdateManifest } from '../services/appUpdateService'
import { authenticateWithBiometrics, checkBiometricAvailability, disableBiometricForOwner, enableBiometricForOwner, isBiometricEnabledForOwner } from '../lib/biometrics'
import { getNativeLauncherIcon, setNativeLauncherIcon, type LauncherIconId } from '../lib/nativeLauncherIcon'
import { localDB } from '../lib/db'

interface AppVersionManifest {
  version: string
  build: number
  commit: string
  minNativeVersion: number
  apkUrl: string
}

function isAppVersionManifest(value: unknown): value is AppVersionManifest {
  if (!value || typeof value !== 'object') return false
  const manifest = value as Partial<AppVersionManifest>
  return typeof manifest.version === 'string'
    && Number.isSafeInteger(manifest.build)
    && typeof manifest.commit === 'string'
    && Number.isSafeInteger(manifest.minNativeVersion)
    && typeof manifest.apkUrl === 'string'
}

export default function Settings() {
  const navigate = useNavigate()
  const location = useLocation()
  const isNativeRuntime = Capacitor.isNativePlatform()
  const [launcherIcon, setLauncherIcon] = useState<LauncherIconId>(() => {
    const saved = localStorage.getItem('rr-capital-app-icon')
    return saved === 'dark' || saved === 'cream' || saved === 'monochrome' ? saved : 'system'
  })
  const [launcherIconMessage, setLauncherIconMessage] = useState('')
  const [launcherIconBusy, setLauncherIconBusy] = useState(false)
  const telegramBotUsername = (import.meta.env.VITE_TELEGRAM_BOT_USERNAME || 'ridhwans_fin_bot').replace(/^@/, '')
  const { themeMode, setTheme } = useTheme()
  const { flags: featureFlags } = useOptionalFeatures()
  const workspace = useWorkspaceLayoutContext()
  useEffect(() => {
    let active = true
    void getNativeLauncherIcon().then(icon => {
      if (!active) return
      setLauncherIcon(icon)
      localStorage.setItem('rr-capital-app-icon', icon)
    }).catch(() => undefined)
    return () => { active = false }
  }, [])
  useEffect(() => {
    if (!launcherIconMessage) return
    const timeout = window.setTimeout(() => setLauncherIconMessage(''), 2600)
    return () => window.clearTimeout(timeout)
  }, [launcherIconMessage])
  const chooseLauncherIcon = async (icon: LauncherIconId) => {
    if (launcherIconBusy) return
    setLauncherIconBusy(true)
    setLauncherIconMessage('')
    try {
      const activeIcon = await setNativeLauncherIcon(icon)
      setLauncherIcon(activeIcon)
      localStorage.setItem('rr-capital-app-icon', activeIcon)
      const title = activeIcon === 'system' ? 'System Default' : activeIcon === 'dark' ? 'Dark Inverted' : activeIcon === 'cream' ? 'Classic Cream' : 'Minimalist'
      setLauncherIconMessage(isNativeRuntime
        ? 'Launcher icon updated. (Return to Home Screen to view changes)'
        : `${title} icon applied.`)
    } catch (error) {
      setLauncherIconMessage(safeCaughtErrorMessage(error, 'Could not change the app icon.'))
    } finally {
      setLauncherIconBusy(false)
    }
  }
  const [navbarModalOpen, setNavbarModalOpen] = useState(false)
  const [navbarEditorViewport, setNavbarEditorViewport] = useState<'mobile' | 'desktop'>(workspace.isMobile ? 'mobile' : 'desktop')
  useModalBack(navbarModalOpen, () => setNavbarModalOpen(false))
  useEffect(() => {
    if (!navbarModalOpen) return
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setNavbarModalOpen(false) }
    document.addEventListener('keydown', closeOnEscape)
    return () => document.removeEventListener('keydown', closeOnEscape)
  }, [navbarModalOpen])
  const [checkingAppUpdate, setCheckingAppUpdate] = useState(false)
  const [installedApkVersion, setInstalledApkVersion] = useState('Loading installed APK info…')
  const [installedApkBuild, setInstalledApkBuild] = useState<number | null>(null)
  const [androidApkRelease, setAndroidApkRelease] = useState<ApkUpdateManifest | null>(null)
  const [androidApkUpdateState, setAndroidApkUpdateState] = useState<'idle' | 'current' | 'available' | 'error'>('idle')
  const [appUpdateStatus, setAppUpdateStatus] = useState('')
  const [lastAppUpdateCheck, setLastAppUpdateCheck] = useState(() => localStorage.getItem('rr-capital-remote-version-checked-at') || '')
  const [appUpdateAvailable, setAppUpdateAvailable] = useState(() => localStorage.getItem('rr-capital-update-available') === 'true')
  const [installedWebVersion, setInstalledWebVersion] = useState(import.meta.env.VITE_OTA_RELEASE_VERSION || currentRelease.version)
  const [remoteAppManifest, setRemoteAppManifest] = useState<AppVersionManifest | null>(() => {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem('rr-capital-remote-version-manifest') || 'null')
      return isAppVersionManifest(stored) ? stored : null
    } catch {
      return null
    }
  })
  const remoteWebVersion = remoteAppManifest?.version || ''
  const [showReleaseDetails, setShowReleaseDetails] = useState(false)
  const [releaseInfo, setReleaseInfo] = useState<ReleaseNotes>(currentRelease)

  useEffect(() => {
    if (!isNativeRuntime) return
    let active = true
    void CapacitorApp.getInfo().then(info => {
      if (!active) return
      const build = Number.parseInt(info.build || '', 10)
      setInstalledApkVersion(info.version || 'Unknown')
      setInstalledApkBuild(Number.isSafeInteger(build) ? build : null)
    }).catch(() => {
      if (active) setInstalledApkVersion('Could not read installed APK version')
    })
    return () => { active = false }
  }, [])

  const checkAndroidApkUpdates = async () => {
    if (!isNativeRuntime) return
    setCheckingAppUpdate(true)
    setAndroidApkUpdateState('idle')
    setAndroidApkRelease(null)
    setAppUpdateStatus('Checking the published Android APK version…')
    try {
      const result = await checkAndroidApkUpdate()
      if (!result) throw new Error('APK update checks are available only in the Android app.')
      const manifest = result.manifest
      if (!manifest) throw new Error('The published APK manifest is invalid.')
      setInstalledApkVersion(result.currentVersion)
      setInstalledApkBuild(result.currentBuild)
      setAndroidApkRelease(manifest)
      setAndroidApkUpdateState(result.updateAvailable ? 'available' : 'current')
      setAppUpdateStatus(result.updateAvailable
        ? `Update Available: v${manifest.version} (Build ${manifest.buildNumber})`
        : 'You are on the latest version.')
    } catch (error) {
      setAndroidApkUpdateState('error')
      setAppUpdateStatus(safeCaughtErrorMessage(error, 'Could not check for APK updates. Check your connection and try again.'))
    } finally {
      setCheckingAppUpdate(false)
    }
  }

  const openAndroidApkDownload = async () => {
    if (!isNativeRuntime || !androidApkRelease) return
    setAppUpdateStatus('Opening Android download…')
    try {
      await downloadAndInstallAndroidApk(androidApkRelease)
      setAppUpdateStatus('APK opened in your browser. Complete the download, then tap the downloaded file to install.')
    } catch (error) {
      setAppUpdateStatus(safeCaughtErrorMessage(error, 'Could not open the APK in your browser.'))
    }
  }

  const loadReleaseInfo = async () => {
    try {
      const response = await fetch('/release-notes.json', { cache: 'no-store' })
      if (!response.ok) return
      const value = await response.json() as Partial<ReleaseNotes>
      if (typeof value.version !== 'string' || typeof value.releasedAt !== 'string' || !Number.isFinite(Date.parse(value.releasedAt)) || typeof value.brief !== 'string' || !Array.isArray(value.details)) return
      setReleaseInfo({
        version: value.version.slice(0, 40),
        releasedAt: value.releasedAt,
        brief: value.brief.slice(0, 600),
        details: value.details.filter((detail): detail is string => typeof detail === 'string').slice(0, 30).map(detail => detail.slice(0, 600)),
      })
    } catch {
      // Keep the bundled release notes available while offline.
    }
  }

  useEffect(() => {
    const markAvailable = () => setAppUpdateAvailable(true)
    const syncVersionManifest = (event: Event) => {
      const detail = (event as CustomEvent<{ manifest?: unknown; checkedAt?: string }>).detail
      if (detail && isAppVersionManifest(detail.manifest)) setRemoteAppManifest(detail.manifest)
      if (typeof detail?.checkedAt === 'string') setLastAppUpdateCheck(detail.checkedAt)
    }
    window.addEventListener('rr:update-found', markAvailable)
    window.addEventListener('rr:version-manifest', syncVersionManifest)
    const releaseNotesTimer = window.setTimeout(() => { void loadReleaseInfo() }, 0)
    return () => {
      window.clearTimeout(releaseNotesTimer)
      window.removeEventListener('rr:update-found', markAvailable)
      window.removeEventListener('rr:version-manifest', syncVersionManifest)
    }
  }, [])

  useEffect(() => {
    if (location.pathname !== '/settings') return
    if (['navbar', 'navigation'].includes(new URLSearchParams(location.search).get('section') || '')) setNavbarModalOpen(true)
  }, [location.pathname, location.search])

  const checkForAppUpdate = async () => {
    if (isNativeRuntime) return
    setCheckingAppUpdate(true)
    setAppUpdateStatus('Checking for an update…')
    const checkedAt = new Date().toISOString()
    setLastAppUpdateCheck(checkedAt)
    localStorage.setItem('rr-capital-remote-version-checked-at', checkedAt)
    try {
      await loadReleaseInfo()
      const appManifestResponse = await fetch(window.location.origin + '/version.json', { cache: 'no-store' })
      if (appManifestResponse.ok) {
        const manifest: unknown = await appManifestResponse.json()
        if (isAppVersionManifest(manifest)) {
          setRemoteAppManifest(manifest)
          localStorage.setItem('rr-capital-remote-version-manifest', JSON.stringify(manifest))
        }
      }
      const registration = await navigator.serviceWorker?.getRegistration()
      if (!registration) {
        setAppUpdateStatus('Update checks are unavailable until the app has finished installing on this device.')
        return
      }
      setInstalledWebVersion(import.meta.env.VITE_OTA_RELEASE_VERSION || currentRelease.version)
      await registration.update()
      const waiting = registration.waiting || (registration.installing?.state === 'installed' ? registration.installing : null)
      if (waiting) {
        localStorage.setItem('rr-capital-update-available', 'true')
        setAppUpdateAvailable(true)
        setAppUpdateStatus('A new version is ready to install.')
      } else {
        setAppUpdateStatus('You’re using the latest version available to this device.')
      }
    } catch {
      setAppUpdateStatus('Could not check right now. Check your connection and try again.')
    } finally {
      setCheckingAppUpdate(false)
    }
  }

  const installAppUpdate = () => window.dispatchEvent(new Event('rr:install-app-update'))
  const [featureBusy, setFeatureBusy] = useState(false)
  const [featureError, setFeatureError] = useState('')
  const [isSigningOut, setIsSigningOut] = useState(false)
  const [signOutError, setSignOutError] = useState('')
  const [wipeConfirmText, setWipeConfirmText] = useState('')
  const [wipeBusy, setWipeBusy] = useState(false)
  const [wipeMessage, setWipeMessage] = useState('')
  // Server wipe runs first; local queued entries are kept if it fails.
  const wipeFinancialData = async () => {
    if (wipeConfirmText !== 'DELETE' || wipeBusy) return
    setWipeBusy(true)
    setWipeMessage('')
    try {
      const { data: { user } } = await supabase.auth.getUser()
      const { error } = await supabase.rpc('reset_owner_financial_data')
      if (error) throw error
      if (user) {
        try {
          await localDB.transaction('rw', localDB.outbox, localDB.accountCache, localDB.contactCache, async () => {
            await localDB.outbox.where('owner_id').equals(user.id).delete()
            await localDB.accountCache.delete(user.id)
            await localDB.contactCache.delete(user.id)
          })
        } catch {
          // The reload below clears in-memory state; caches refill from the server.
        }
      }
      window.location.reload()
    } catch (err) {
      setWipeMessage(safeCaughtErrorMessage(err, 'Could not clear your data. Nothing was changed.'))
      setWipeBusy(false)
    }
  }
  const [guidedHelpEnabled, setGuidedHelpState] = useState(true)
  const [searchQuery, setSearchQuery] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  const [isSavingProfile, setIsSavingProfile] = useState(false)
  const [userId, setUserId] = useState<string | null>(null)
  const [isRegisteringPasskey, setIsRegisteringPasskey] = useState(false)
  const [passkeyMessage, setPasskeyMessage] = useState('')
  const [editingPasskey, setEditingPasskey] = useState<string | null>(null)
  const [passkeyDraftName, setPasskeyDraftName] = useState('')
  const passkeyController = useRef<AbortController | null>(null)
  const passkeyOwner = useRef(userId)
  passkeyOwner.current = userId
  useEffect(() => {
    setIsRegisteringPasskey(false); setPasskeyMessage('')
    return () => { passkeyController.current?.abort() }
  }, [userId])
  const [telegramToken, setTelegramToken] = useState('')
  const [telegramLinkError, setTelegramLinkError] = useState('')
  const [telegramWebhookWarning, setTelegramWebhookWarning] = useState('')
  const [telegramBusy, setTelegramBusy] = useState(false)
  const [telegramLinked, setTelegramLinked] = useState<boolean | null>(null)
  const [telegramExpiresAt, setTelegramExpiresAt] = useState(0)

  const [defaultProfile] = useState(() => ({
    full_name: '',
    username: '',
    theme_mode: themeMode,
    theme_accent: 'coral',
    ai_model: 'gemini-1.5-flash',
    ai_persona: 'Analyst',
    is_biometric_enabled: false,
    registered_devices: [] as any[]
  }))
  const [originalProfile, setOriginalProfile] = useState(defaultProfile)
  const [draftProfile, setDraftProfile] = useState(defaultProfile)
  const [nativeBiometryVerified, setNativeBiometryVerified] = useState(false)
  const isProfileModified = JSON.stringify(originalProfile) !== JSON.stringify(draftProfile)
  const unsavedActionsRef = useRef<HTMLDivElement>(null)
  const discardActionRef = useRef<HTMLButtonElement>(null)
  const saveActionRef = useRef<HTMLButtonElement>(null)
  const capIndexRef = useRef<0 | 1>(1)
  const capFrameRef = useRef<number | null>(null)

  const moveUnsavedCap = useCallback((index: 0 | 1, animate = true) => {
    const actions = unsavedActionsRef.current
    const target = index === 0 ? discardActionRef.current : saveActionRef.current
    if (!actions || !target) return

    if (index !== capIndexRef.current) {
      actions.style.setProperty('--cap-origin', index > capIndexRef.current ? 'left' : 'right')
      capIndexRef.current = index
    }

    // Measure both elements in the same rendered coordinate space. The dialog
    // animates with `scale`, which changes getBoundingClientRect() dimensions;
    // normalize by the track's rendered/layout width ratio so the cap's CSS
    // coordinates stay exact during its first reveal as well as later hovers.
    const actionsRect = actions.getBoundingClientRect()
    const targetRect = target.getBoundingClientRect()
    const scaleX = actions.offsetWidth > 0 ? actionsRect.width / actions.offsetWidth : 1
    const targetX = (targetRect.left - actionsRect.left) / (scaleX || 1)
    const targetWidth = targetRect.width / (scaleX || 1)
    const cap = getCapBounds(actions.offsetWidth, targetX, targetWidth)
    actions.style.setProperty('--cap-x', `${cap.x}px`)
    actions.style.setProperty('--cap-w', `${cap.width}px`)
    actions.dataset.capPositioned = 'true'
    if (animate) {
      actions.classList.remove('is-squishing')
      void actions.offsetWidth
      actions.classList.add('is-squishing')
    }
  }, [])

  useLayoutEffect(() => {
    if (!isProfileModified) return

    const actions = unsavedActionsRef.current
    const discard = discardActionRef.current
    const save = saveActionRef.current
    if (!actions || !discard || !save) return

    // Hide the cap and disable its slide while a newly visible dialog is
    // being measured. The first animation frame gets the final rendered
    // button geometry before the cap is revealed or transitions are enabled.
    actions.classList.remove('is-ready')
    actions.dataset.capPositioned = 'false'
    if (capFrameRef.current !== null) cancelAnimationFrame(capFrameRef.current)
    capFrameRef.current = requestAnimationFrame(() => {
      moveUnsavedCap(capIndexRef.current, false)
      // Let the exact geometry paint once with transitions disabled. Only
      // enable the spring slide on the following frame for later interaction.
      capFrameRef.current = requestAnimationFrame(() => {
        actions.classList.add('is-ready')
        capFrameRef.current = null
      })
    })

    const resizeObserver = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => moveUnsavedCap(capIndexRef.current, false))
      : null
    resizeObserver?.observe(actions)
    resizeObserver?.observe(discard)
    resizeObserver?.observe(save)
    window.addEventListener('resize', onUnsavedCapResize)
    if (document.fonts) void document.fonts.ready.then(() => moveUnsavedCap(capIndexRef.current, false))

    return () => {
      if (capFrameRef.current !== null) cancelAnimationFrame(capFrameRef.current)
      resizeObserver?.disconnect()
      window.removeEventListener('resize', onUnsavedCapResize)
    }

    function onUnsavedCapResize() {
      moveUnsavedCap(capIndexRef.current, false)
    }
  }, [isProfileModified, moveUnsavedCap])

  // Local Security State
  const [autoLock, setAutoLock] = useState(false)
  const [lockTime, setLockTime] = useState('3')
  const [savedPin, setSavedPin] = useState('')
  const [hasPinConfigured, setHasPinConfigured] = useState(false)
  const [isPinSaving, setIsPinSaving] = useState(false)

  useEffect(() => {
    setTheme(normalizeThemeMode(draftProfile.theme_mode))
  }, [draftProfile.theme_mode, setTheme])

  useEffect(() => {
    const fetchSettings = async () => {
      try {
        // getSession reads the already established local session. ProtectedRoute has
        // verified access; RLS remains the authority for every query below.
        const { data: { session } } = await supabase.auth.getSession()
        const user = session?.user
        if (user) {
          setUserId(user.id)
          setGuidedHelpState(isGuidedHelpEnabled(user.id))
          void supabase.rpc('get_telegram_link_status').then(({data:linkedStatus,error})=>{
            setTelegramLinked(error ? null : linkedStatus===true)
          })
          const { data } = await supabase.from('profiles').select('full_name, username, theme_mode, theme_accent, ai_model, ai_persona, is_biometric_enabled, registered_devices').eq('id', user.id).single()
          if (data) {
            const themeMode = normalizeThemeMode(data.theme_mode)
            const uniqueDevices = uniqueRegisteredCredentials(data.registered_devices)
            const loadedProfile = { ...defaultProfile, ...data, theme_mode: themeMode, registered_devices: uniqueDevices }
            setOriginalProfile(loadedProfile)
            setDraftProfile(loadedProfile)
            
            // Keep device preferences locally; Gemini credentials are managed server-side in Vault.
            localStorage.setItem('financial_os_devices', JSON.stringify(loadedProfile.registered_devices))
            localStorage.setItem('financial_os_bio_enabled', loadedProfile.is_biometric_enabled ? 'true' : 'false')
            if (Capacitor.isNativePlatform()) {
              void isBiometricEnabledForOwner(user.id).then(setNativeBiometryVerified).catch(() => setNativeBiometryVerified(false))
              if (!loadedProfile.is_biometric_enabled) void disableBiometricForOwner(user.id).catch(() => undefined)
            }
          }
        }

        setAutoLock(localStorage.getItem('financial_os_autolock') === 'true')
        setLockTime(localStorage.getItem('financial_os_lock_time') || '3')
        // PBKDF2 migration is local-only and can take noticeable time on phones.
        // Keep the settings page responsive while it runs.
        setHasPinConfigured(hasAppPinConfigured())
        void migrateLegacyAppPin().then(() => setHasPinConfigured(hasAppPinConfigured()))
          .catch(() => console.warn('Could not migrate the local app PIN'))
        setSavedPin('')

      } catch {
        console.error('Could not load settings')
      } finally {
        setIsLoading(false)
      }
    }
    fetchSettings()
  }, [defaultProfile])

  const signOut = async () => {
    if (isSigningOut) return
    if (isProfileModified && !window.confirm('You have unsaved settings. Sign out and discard them?')) return
    setIsSigningOut(true)
    setSignOutError('')
    try {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession()
      if (sessionError) throw sessionError

      let pendingCount: number | null = 0
      if (session?.user.id) {
        try {
          const { localDB } = await import('../lib/db')
          pendingCount = await localDB.outbox.where('owner_id').equals(session.user.id)
            .filter(item => item.sync_status !== 'synced').count()
        } catch {
          pendingCount = null
        }
      }
      if (pendingCount === null) {
        if (!window.confirm('I could not check this browser for saved offline transactions. They may remain on this device after sign-out. Continue?')) return
      } else if (pendingCount > 0) {
        const noun = pendingCount === 1 ? 'transaction' : 'transactions'
        if (!window.confirm(`${pendingCount} offline ${noun} will remain saved on this browser after sign-out. You can review them under Offline transactions when you sign in again. Continue?`)) return
      }

      const { error } = await supabase.auth.signOut({ scope: 'local' })
      if (error) throw error
      // Supabase's PKCE verifier is one-use; remove any stale verifier left by
      // a canceled browser OAuth flow before the next native sign-in attempt.
      for (let index = window.localStorage.length - 1; index >= 0; index -= 1) {
        const key = window.localStorage.key(index)
        if (key?.startsWith('sb-') && key.includes('-code-verifier')) {
          window.localStorage.removeItem(key)
        }
      }
      window.location.replace('/auth')
    } catch {
      setSignOutError('Sign-out could not be confirmed. Check your connection and try again.')
    } finally {
      setIsSigningOut(false)
    }
  }


  useEffect(() => {
    if (!isProfileModified) return
    const guardInternalNavigation = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return
      const anchor = event.target.closest('a[href]') as HTMLAnchorElement | null
      if (!anchor || anchor.target || anchor.hasAttribute('download')) return
      const target = new URL(anchor.href, window.location.href)
      if (target.origin !== window.location.origin || target.pathname === '/settings') return
      if (!window.confirm('You have unsaved settings. Leave and discard them?')) {
        event.preventDefault()
        event.stopImmediatePropagation()
        return
      }
      event.preventDefault()
      event.stopImmediatePropagation()
      navigate(`${target.pathname}${target.search}${target.hash}`)
    }
    document.addEventListener('click', guardInternalNavigation, true)
    return () => document.removeEventListener('click', guardInternalNavigation, true)
  }, [isProfileModified, navigate])

  useEffect(() => {
    if (!isProfileModified) return
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warnBeforeUnload)
    return () => window.removeEventListener('beforeunload', warnBeforeUnload)
  }, [isProfileModified])

  const handleSaveProfile = async () => {
    setIsSavingProfile(true)
    let priorNativeBiometry: boolean | null = null
    let nativeBiometryWriteCompleted = false
    try {
      if (!userId) throw new Error('No user found')
      if (draftProfile.is_biometric_enabled && !hasAppPinConfigured()) {
        alert('Set an app PIN before enabling biometrics. It is needed if biometric verification is cancelled or fails.')
        window.dispatchEvent(new CustomEvent('rr:settings-focus', {detail:{category:'security',target:'settings-app-pin'}}))
        return
      }
      if (Capacitor.isNativePlatform() && draftProfile.is_biometric_enabled && !nativeBiometryVerified && !(await isBiometricEnabledForOwner(userId))) {
        alert('Confirm this device’s biometrics before saving Biometric Unlock.')
        return
      }
      if (Capacitor.isNativePlatform()) {
        priorNativeBiometry = await isBiometricEnabledForOwner(userId)
        if (draftProfile.is_biometric_enabled) await enableBiometricForOwner(userId)
        else await disableBiometricForOwner(userId)
        nativeBiometryWriteCompleted = true
      }
      const profileUpdate = {
        full_name: draftProfile.full_name,
        username: draftProfile.username,
        theme_mode: draftProfile.theme_mode,
        theme_accent: draftProfile.theme_accent,
        ai_model: draftProfile.ai_model,
        is_biometric_enabled: draftProfile.is_biometric_enabled,
        registered_devices: draftProfile.registered_devices
      }
      const { error } = await supabase.from('profiles').update(profileUpdate).eq('id', userId)
      if (error) throw error
      
      setOriginalProfile(draftProfile)
      localStorage.setItem('financial_os_devices', JSON.stringify(draftProfile.registered_devices))
      localStorage.setItem('financial_os_bio_enabled', draftProfile.is_biometric_enabled ? 'true' : 'false')
      if (Capacitor.isNativePlatform()) {
        setNativeBiometryVerified(draftProfile.is_biometric_enabled)
        window.dispatchEvent(new CustomEvent('rr:native-biometry-enabled', { detail: { enabled: draftProfile.is_biometric_enabled } }))
      }
    } catch {
      if (userId && Capacitor.isNativePlatform() && nativeBiometryWriteCompleted && priorNativeBiometry !== null) {
        const restore = priorNativeBiometry ? enableBiometricForOwner(userId) : disableBiometricForOwner(userId)
        await restore.catch(() => undefined)
      }
      alert('Failed to save settings.')
    } finally {
      setIsSavingProfile(false)
    }
  }

  const toggleBudgets = async () => {
    const enabled = !featureFlags.budgets
    if (enabled && !window.confirm('Enable budgets? This stores private budget envelopes and compares them with your categorized completed expenses. It will not create entries, move money, or block transactions.')) return
    if (!enabled && !window.confirm('Turn budgets off? Your budget data will be kept and will return if you enable budgets again.')) return
    setFeatureBusy(true); setFeatureError('')
    try { await setOptionalFeature('budgets', enabled) }
    catch (error) { setFeatureError(safeCaughtErrorMessage(error, 'Could not update this feature setting. Try again.')) }
    finally { setFeatureBusy(false) }
  }

  const toggleCalculators = async () => {
    const enabled = !featureFlags.calculators
    if (enabled && !window.confirm('Enable read-only calculators? They use values you enter, save no scenarios, and never create or change financial records.')) return
    setFeatureBusy(true); setFeatureError('')
    try { await setOptionalFeature('calculators', enabled) }
    catch (error) { setFeatureError(safeCaughtErrorMessage(error, 'Could not update this feature setting. Try again.')) }
    finally { setFeatureBusy(false) }
  }

  const toggleShoppingLists = async () => {
    const enabled = !featureFlags.shopping_lists
    if (enabled && !window.confirm('Enable shopping lists? Items and expected costs are private planning records. Marking an item purchased will not create a transaction or update an account.')) return
    if (!enabled && !window.confirm('Turn shopping lists off? Your lists and items will be kept and return if you enable this module again.')) return
    setFeatureBusy(true); setFeatureError('')
    try { await setOptionalFeature('shopping_lists', enabled) }
    catch (error) { setFeatureError(safeCaughtErrorMessage(error, 'Could not update this feature setting. Try again.')) }
    finally { setFeatureBusy(false) }
  }

  const toggleAccountHealth = async () => {
    const enabled = !featureFlags.account_health
    if (enabled && !window.confirm('Enable account health context? You can set your own minimum balances and statement/due days. RR Capital will show only rule-based warnings on Accounts; it will not change balances, fetch bank data, or calculate amounts due.')) return
    if (!enabled && !window.confirm('Turn account health off? Your thresholds and due-day settings will be kept and return if you enable the module again.')) return
    setFeatureBusy(true); setFeatureError('')
    try { await setOptionalFeature('account_health', enabled) }
    catch (error) { setFeatureError(safeCaughtErrorMessage(error, 'Could not update this feature setting. Try again.')) }
    finally { setFeatureBusy(false) }
  }

  const toggleFinancialHealthScore = async () => {
    const enabled = !featureFlags.financial_health_score
    if (enabled && !window.confirm('Enable the private wellness indicator? It is read-only, uses only eligible personal records, and is not a credit score or financial advice.')) return
    if (!enabled && !window.confirm('Turn the wellness indicator off? No score data is stored, and your financial records will be unchanged.')) return
    setFeatureBusy(true); setFeatureError('')
    try { await setOptionalFeature('financial_health_score', enabled) }
    catch (error) { setFeatureError(safeCaughtErrorMessage(error, 'Could not update this feature setting. Try again.')) }
    finally { setFeatureBusy(false) }
  }

  const toggleGuidedHelp = () => {
    if (!userId) return
    const enabled = !guidedHelpEnabled
    setGuidedHelpState(enabled)
    setGuidedHelpEnabled(userId, enabled)
  }

  const requestTelegramLink = async () => {
    setTelegramBusy(true)
    setTelegramLinkError('')
    setTelegramWebhookWarning('')
    try {
      const { data: setup, error: setupError } = await supabase.functions.invoke('telegram-webhook', { body: { action: 'configure' } })
      if (setupError) {
        let message = 'Could not configure the Telegram bot. Please retry.'
        try {
          const response = setupError.context as Response
          const body = await response?.json()
          if (typeof body?.error === 'string') message = body.error
        } catch { /* Keep the actionable fallback when no response body is available. */ }
        throw new Error(message)
      }
      if (setup?.configured !== true) throw new Error(setup?.error || 'Could not configure the Telegram bot.')
      if (setup?.webhookReady !== true) throw new Error('Telegram accepted the setup, but its webhook could not be verified. Please retry.')
      if (setup.hasDeliveryError) {
        setTelegramWebhookWarning('Telegram reports an earlier delivery error. Try the fresh link below; if the bot still does not reply, contact support.')
      } else if (setup.pendingUpdates > 0) {
        setTelegramWebhookWarning(`Telegram has ${setup.pendingUpdates} queued update${setup.pendingUpdates === 1 ? '' : 's'} to deliver.`)
      }
      const { data, error } = await supabase.rpc('issue_telegram_link_token')
      if (error) throw error
      if (typeof data !== 'string') throw new Error('Could not issue a link code')
      setTelegramToken(data)
      setTelegramExpiresAt(Date.now() + 10 * 60 * 1000)
    } catch (error) {
      setTelegramLinkError(safeCaughtErrorMessage(error, 'Could not create a link code. Try again.'))
    } finally { setTelegramBusy(false) }
  }

  useEffect(() => {
    if (!userId || !telegramToken) return
    const checkLink = async () => {
      if (Date.now() >= telegramExpiresAt) {
        setTelegramToken('')
        setTelegramLinkError('That Telegram link code expired. Tap Link Telegram to create a fresh one.')
        return
      }
      const { data } = await supabase.rpc('get_telegram_link_status')
      if (data === true && !telegramLinked) {
        setTelegramLinked(true)
        setTelegramToken('')
      }
    }
    // Linking remains automatic while Settings is open, without waking the radio
    // every three seconds or polling in a background tab.
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') void checkLink()
    }, 8000)
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') void checkLink()
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [userId, telegramToken, telegramExpiresAt, telegramLinked])

  // --- HARDWARE WEBAUTHN REGISTRATION ---
  const registerNewDevice = async () => {
    if (!userId || passkeyController.current) return
    if (!hasAppPinConfigured()) {
      alert('Set an app PIN before registering biometrics.')
      window.dispatchEvent(new CustomEvent('rr:settings-focus', {detail:{category:'security',target:'settings-app-pin'}}))
      return
    }
    const owner = userId
    const controller = new AbortController()
    passkeyController.current = controller
    setIsRegisteringPasskey(true); setPasskeyMessage('')
    try {
      const device = await registerBrowserPasskey(owner, draftProfile.username, draftProfile.full_name, draftProfile.registered_devices, controller.signal)
      const { data, error } = await supabase.auth.getSession()
      if (controller.signal.aborted || passkeyOwner.current !== owner) return
      if (error || data.session?.user.id !== owner) throw new Error('Sign in again before registering a passkey.')
      if (!hasAppPinConfigured()) throw new Error('Set an app PIN before keeping this passkey registration.')
      if (controller.signal.aborted || passkeyOwner.current !== owner) return
      setDraftProfile(current => ({ ...current, registered_devices: uniqueRegisteredCredentials([...current.registered_devices, { ...device, name: device.provider_name || 'Passkey' }]) }))
      setPasskeyMessage('Passkey added. Save your changes to finish registration.')
    } catch (cause) {
      if (controller.signal.aborted || passkeyOwner.current !== owner) return
      if (cause instanceof DOMException && cause.name === 'InvalidStateError') setPasskeyMessage('This authenticator is already registered. Use its existing passkey or choose another provider.')
      else if (cause instanceof DOMException && cause.name === 'NotAllowedError') setPasskeyMessage('Registration was cancelled or this authenticator was unavailable. No passkey was added.')
      else setPasskeyMessage(safeCaughtErrorMessage(cause,'Passkey registration could not be completed.'))
    } finally {
      if (passkeyController.current === controller) {
        passkeyController.current = null
        if (passkeyOwner.current === owner) setIsRegisteringPasskey(false)
      }
    }
  }

  const savePasskeyName = () => {
    const name = passkeyDraftName.trim().slice(0,80)
    if (!name || !editingPasskey) return
    setDraftProfile(current => ({ ...current, registered_devices: current.registered_devices.map(device => device.id === editingPasskey ? {...device,name} : device) }))
    setEditingPasskey(null)
  }

  const removeDevice = (deviceId: string) => {
    const updatedDevices = (draftProfile.registered_devices || []).filter(d => d.id !== deviceId)
    setDraftProfile({ ...draftProfile, registered_devices: updatedDevices })
  }

  const toggleAutoLock = async () => {
    const newVal = !autoLock
    if (newVal && !hasAppPinConfigured()) {
      alert('Set a four-digit app PIN before enabling Auto-Lock.')
      window.dispatchEvent(new CustomEvent('rr:settings-focus', {detail:{category:'security',target:'settings-app-pin'}}))
      return
    }
    setAutoLock(newVal)
    localStorage.setItem('financial_os_autolock', String(newVal))
  }

  const updatePinDraft = (value: string) => {
    const pin = value.replace(/\D/g, '').substring(0, 4)
    setSavedPin(pin)
    if (pin.length === 4) {
      setIsPinSaving(true)
      void storeAppPin(pin).then(() => {
        setHasPinConfigured(true)
        setSavedPin('')
      }).catch(() => alert('Could not securely save the app PIN in this browser.')).finally(() => setIsPinSaving(false))
    }
  }

  const clearAppPin = async () => {
    if (draftProfile.is_biometric_enabled || originalProfile.is_biometric_enabled || localStorage.getItem('financial_os_bio_enabled') === 'true') {
      alert('Turn off Biometric / FaceID Lock and save that change before removing its fallback PIN.')
      return
    }
    if (Capacitor.isNativePlatform()) {
      try {
        if (userId && await isBiometricEnabledForOwner(userId)) {
          alert('Turn off Biometric / FaceID Lock and save that change before removing its fallback PIN.')
          return
        }
      } catch { alert('Could not verify biometric settings. Please retry before removing the PIN.'); return }
    }
    if (autoLock) {
      alert('Disable Auto-Lock before removing the PIN.')
      return
    }
    await removeAppPin()
    setHasPinConfigured(false)
    setSavedPin('')
  }

  const setBiometricEnabled = async (enabled: boolean) => {
    if (enabled && !hasAppPinConfigured()) {
      alert('Set an app PIN before enabling biometrics. It is needed if biometric verification is cancelled or fails.')
      window.dispatchEvent(new CustomEvent('rr:settings-focus', {detail:{category:'security',target:'settings-app-pin'}}))
      return
    }
    if (enabled && Capacitor.isNativePlatform()) {
      try {
        const availability = await checkBiometricAvailability()
        if (!availability.isAvailable || !availability.isEnrolled) {
          alert(availability.reason || 'Set up a fingerprint or face unlock in Android settings before enabling this option.')
          return
        }
        await authenticateWithBiometrics('Confirm biometric unlock for RR Capital')
        setNativeBiometryVerified(true)
      } catch {
        alert('Biometric confirmation was cancelled or could not be completed. The setting was not changed.')
        return
      }
    } else if (!enabled && Capacitor.isNativePlatform()) {
      setNativeBiometryVerified(false)
    }
    setDraftProfile(prev => ({ ...prev, is_biometric_enabled: enabled }))
  }

  const renderUndo = (key: keyof typeof defaultProfile) => {
    if (JSON.stringify(originalProfile[key]) === JSON.stringify(draftProfile[key])) return null
    return (
      <span className="text-amber-400 font-bold flex items-center gap-1">
        Modified 
        <button onClick={() => setDraftProfile(prev => ({...prev, [key]: originalProfile[key]}))} className="hover:text-amber-300 ml-1 transition-colors">
          <RotateCcw className="w-3 h-3" />
        </button>
      </span>
    )
  }

  const editorKey = navbarEditorViewport === 'mobile' ? 'mobileSelectedUrls' : 'desktopSelectedUrls'
  const editorLimit = navbarEditorViewport === 'mobile' ? 3 : 10
  const editorSelected = workspace.navbarLayout[editorKey]
  const availableNavbarRoutes = ROUTE_REGISTRY.filter(route => route.path !== '/' && route.path !== '/settings' && !route.utility && (!route.optionalFeature || Boolean(featureFlags[route.optionalFeature])))
  const toggleNavbarRoute = (path: string, selected: boolean) => {
    workspace.setNavbarLayout(current => {
      const selectedUrls = current[editorKey]
      if (selected && selectedUrls.length >= editorLimit) return current
      const next = selected ? [...selectedUrls, path] : selectedUrls.filter(item => item !== path)
      return { ...current, [editorKey]: next }
    })
  }
  const moveNavbarRoute = (path: string, offset: -1 | 1) => {
    workspace.setNavbarLayout(current => {
      const selectedUrls = [...current[editorKey]]
      const index = selectedUrls.indexOf(path)
      const nextIndex = index + offset
      if (index < 0 || nextIndex < 0 || nextIndex >= selectedUrls.length) return current
      ;[selectedUrls[index], selectedUrls[nextIndex]] = [selectedUrls[nextIndex], selectedUrls[index]]
      return { ...current, [editorKey]: selectedUrls }
    })
  }

  if (isLoading) {
    return (
      <div className="p-4 sm:p-6 w-full max-w-4xl mx-auto pb-32 animate-pulse" aria-label="Loading settings">
        <div className="mb-8 space-y-3"><div className="h-8 w-40 rounded-lg bg-white/10"/><div className="h-4 w-80 max-w-full rounded bg-white/5"/></div>
        <div className="mb-6 h-12 rounded-2xl border border-white/10 bg-white/5"/>
        <div className="space-y-4">{[0,1,2,3,4].map(i => <div key={i} className="h-24 rounded-2xl border border-white/10 bg-white/5 p-5"><div className="h-4 w-36 rounded bg-white/10"/><div className="mt-4 h-3 w-2/3 rounded bg-white/5"/></div>)}</div>
      </div>
    )
  }

  return (
    <div className="settings-page page-shell w-full max-w-7xl mx-auto animate-in fade-in duration-300 pb-32">
      
      <PageHeader actionInToolbar title="Settings" description="Manage your identity, integrations, and security." icon={<SettingsIcon className="text-emerald-400" />} action={<div className="relative w-full md:w-72">
          <Search className="w-5 h-5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input 
            type="text" 
            placeholder="Search settings..." 
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search settings" className="w-full bg-[var(--surface-soft)] text-[var(--ink)] border border-[var(--line)] rounded-xl pl-10 pr-4 py-3 text-sm outline-none focus:border-[var(--brand-primary)] transition-colors placeholder:text-[var(--muted)]"
          />
        </div>} actionClassName="md:w-72" />

      {navbarModalOpen && <FinancialModal title="Customize navigation shortcuts" description="Choose mobile dock and desktop shortcuts." eyebrow="Navigation" onClose={() => setNavbarModalOpen(false)} closeLabel="Close navigation customization" className="financial-modal--navigation" motionKey={navbarEditorViewport}>
          <div className="fm-body">
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5"><LiquidGlassSwitcher activeKey={navbarEditorViewport} label="Navigation shortcut layout" role="tablist" className="app-modal-liquid-switcher navbar-viewport-switcher inline-flex items-center">
            {(['mobile', 'desktop'] as const).map(viewport => {
              const selectedCount = workspace.navbarLayout[viewport === 'mobile' ? 'mobileSelectedUrls' : 'desktopSelectedUrls'].length
              const visibleCount = viewport === 'mobile' ? selectedCount : Math.min(selectedCount, workspace.desktopCapacity)
              const slotLimit = viewport === 'mobile' ? 3 : workspace.desktopCapacity
              return <button key={viewport} id={`navbar-${viewport}-tab`} type="button" role="tab" aria-selected={navbarEditorViewport === viewport} aria-controls="navbar-editor-panel" onClick={() => setNavbarEditorViewport(viewport)} {...liquidGlassItemProps(viewport, navbarEditorViewport === viewport, 'min-h-10 flex-1 justify-center gap-2 px-2 text-center text-xs font-semibold')}>
                {viewport === 'mobile' ? <Smartphone className="h-4 w-4" /> : <Laptop className="h-4 w-4" />}<span>{viewport === 'mobile' ? 'Mobile dock' : 'Desktop quick access'}</span><span aria-label={viewport === 'mobile' ? `${selectedCount} of 3 mobile shortcuts selected` : `${visibleCount} of ${slotLimit} desktop shortcuts visible; ${selectedCount} of 10 saved`} className="navbar-viewport-switcher__count"><ModalChangeText text={`${visibleCount} / ${slotLimit}`}/></span>
              </button>
            })}
          </LiquidGlassSwitcher><span className="text-right text-xs text-[var(--muted)]">{workspace.isMobile ? 'Current viewport · Mobile' : 'Current viewport · Desktop'}<br /><strong className="text-[var(--ink)]"><ModalChangeText text={`${editorSelected.length}/${editorLimit} saved - ${navbarEditorViewport === 'mobile' ? editorSelected.length : Math.min(editorSelected.length, workspace.desktopCapacity)}/${navbarEditorViewport === 'mobile' ? 3 : workspace.desktopCapacity} visible`}/></strong></span></div>
          <div id="navbar-editor-panel" role="tabpanel" aria-labelledby={`navbar-${navbarEditorViewport}-tab`} className="min-w-0">
            <div className="mb-4 rounded-xl border border-[var(--line)] bg-[var(--surface-soft)] px-3 py-2 text-xs leading-5 text-[var(--muted)]"><ModalChangeText text={navbarEditorViewport === 'mobile' ? 'Fixed order: Dashboard · page · Add · page · page. Select up to 3 pages. Settings and Notifications are in the header.' : 'Save up to 10 desktop shortcuts. They stay in your chosen order in the sidebar; All pages always contains the other enabled modules.'}/></div>
            <div className="space-y-5">{SETTINGS_GROUPS.map(group => {
              const routes = availableNavbarRoutes.filter(route => route.settingsGroup === group)
              if (!routes.length) return null
              return <section key={group} aria-label={`${group} customization`}><h3 className="mb-2 text-[11px] font-bold uppercase tracking-[.12em] text-[var(--muted)]">{group}</h3><div className="space-y-2">{routes.map(route => {
                const index = editorSelected.indexOf(route.path)
                const selected = index >= 0
                const locked = !selected && editorSelected.length >= editorLimit
                return <div key={route.path} className={`flex min-w-0 items-center gap-3 rounded-xl border border-[var(--line)] bg-[var(--surface-card)] p-3 ${locked ? 'opacity-55' : ''}`}>
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--brand-tint)] text-[var(--brand-primary-active)]"><route.icon className="h-4 w-4" /></span><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{route.title}{route.optionalFeature ? ' · Optional' : ''}</p><p className="truncate text-xs text-[var(--muted)]"><ModalChangeText text={selected ? `Navbar position ${index + 1}` : route.settingsGroup}/></p></div>
                  {selected && <div className="flex shrink-0 items-center"><button type="button" aria-label={`Move ${route.title} up`} disabled={index === 0} onClick={() => moveNavbarRoute(route.path, -1)} className="grid h-8 w-8 place-items-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-strong)] disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button><button type="button" aria-label={`Move ${route.title} down`} disabled={index === editorSelected.length - 1} onClick={() => moveNavbarRoute(route.path, 1)} className="grid h-8 w-8 place-items-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-strong)] disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button></div>}
                  <LiquidSwitch label={`Show ${route.title} in ${navbarEditorViewport === 'mobile' ? 'mobile dock' : 'desktop quick access'}`} checked={selected} disabled={locked} onCheckedChange={checked => toggleNavbarRoute(route.path, checked)} />
                </div>
              })}</div></section>
            })}</div>
          </div>
        </div><footer className="fm-footer"><button type="button" onClick={() => setNavbarModalOpen(false)}>Done</button></footer>
      </FinancialModal>}

      {createPortal(
        <div
          role="region"
          aria-label="Unsaved changes"
          aria-hidden={!isProfileModified}
          inert={!isProfileModified}
          data-state={isProfileModified ? 'visible' : 'hidden'}
          className={`liquid-unsaved-dialog ${isProfileModified ? 'is-visible' : ''}`}
        >
          <span className="liquid-unsaved-dialog__label">
            <span className="liquid-unsaved-dialog__dot" aria-hidden="true" />
            You have unsaved changes
          </span>
          <div
            ref={unsavedActionsRef}
            className="liquid-unsaved-dialog__actions"
            data-cap-positioned="false"
            onPointerLeave={() => moveUnsavedCap(1)}
            onPointerMove={(event) => {
              const discard = discardActionRef.current
              const save = saveActionRef.current
              if (!discard || !save) return
              const x = event.clientX
              const discardRect = discard.getBoundingClientRect()
              const saveRect = save.getBoundingClientRect()
              if (x >= discardRect.left && x <= discardRect.right) moveUnsavedCap(0)
              else if (x >= saveRect.left && x <= saveRect.right) moveUnsavedCap(1)
            }}
          >
            <button
              ref={discardActionRef}
              type="button"
              className="liquid-unsaved-dialog__btn"
              onPointerEnter={() => moveUnsavedCap(0)}
              onPointerMove={() => moveUnsavedCap(0)}
              onFocus={() => moveUnsavedCap(0)}
              onClick={() => setDraftProfile(originalProfile)}
            >
              Discard
            </button>
            <button
              ref={saveActionRef}
              type="button"
              className="liquid-unsaved-dialog__btn liquid-unsaved-dialog__btn--save"
              onPointerEnter={() => moveUnsavedCap(1)}
              onPointerMove={() => moveUnsavedCap(1)}
              onFocus={() => moveUnsavedCap(1)}
              onClick={handleSaveProfile}
              disabled={isSavingProfile || isRegisteringPasskey}
            >
              {isSavingProfile ? <Loader2 className="h-4 w-4 animate-spin" aria-label="Saving" /> : 'Save All Changes'}
            </button>
          </div>
        </div>,
        document.body
      )}

      <SettingsWorkspace query={searchQuery} onQueryChange={setSearchQuery} dirty={isProfileModified} modalOpen={navbarModalOpen}>

        <SettingsPanel category="updates"><section id="app-updates" className="surface-panel scroll-mt-20 rounded-3xl p-6 md:p-8">
          {isNativeRuntime ? <>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[var(--brand-tint)] text-[var(--brand-primary-active)]"><Download className="h-5 w-5" /></span>
                <div><h2 className="text-xl font-bold">Android Native App Updates</h2><p className="mt-1 text-sm text-[var(--muted)]">Check and install the latest RR Capital Android APK.</p></div>
              </div>
              <button type="button" onClick={() => void checkAndroidApkUpdates()} disabled={checkingAppUpdate} className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface-soft)] px-4 text-sm font-semibold text-[var(--ink)] hover:bg-[var(--surface-strong)] disabled:opacity-50"><RefreshCw className={'h-4 w-4 ' + (checkingAppUpdate ? 'animate-spin' : '')} />{checkingAppUpdate ? 'Checking…' : 'Check for Updates'}</button>
            </div>
            <div className="mt-5 rounded-2xl border border-[var(--line)] bg-[var(--surface-soft)] p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Current Installed APK Version &amp; Build</p>
              <p className="mt-2 text-lg font-bold text-[var(--ink)]">v{installedApkVersion}{installedApkBuild !== null ? ` (Build ${installedApkBuild})` : ''}</p>
            </div>
            {appUpdateStatus && androidApkUpdateState !== 'available' && androidApkUpdateState !== 'current' && <p role="status" className="mt-3 text-sm text-[var(--muted)]">{appUpdateStatus}</p>}
            {androidApkUpdateState === 'available' && androidApkRelease && <div className="mt-4 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4" role="status">
              <p className="text-base font-bold text-[var(--ink)]">Update Available: v{androidApkRelease.version} (Build {androidApkRelease.buildNumber})</p>
              <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{androidApkRelease.releaseNotes}</p>
              <button type="button" onClick={() => void openAndroidApkDownload()} className="mt-4 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[var(--brand-primary)] px-5 text-sm font-bold text-white hover:bg-[var(--brand-primary-active)]"><Download className="h-4 w-4" />Download &amp; Install APK</button>
            </div>}
            {androidApkUpdateState === 'current' && <p role="status" className="mt-4 inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-sm font-semibold text-emerald-700 dark:text-emerald-300"><Check className="h-4 w-4" />You are on the latest version.</p>}
          </> : <>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[var(--brand-tint)] text-[var(--brand-primary-active)]"><Download className="h-5 w-5" /></span>
              <div><h2 className="text-xl font-bold">App Version &amp; Updates</h2><p className="mt-1 text-sm text-[var(--muted)]">Keep RR Capital current on this device.</p></div>
            </div>
            <button type="button" onClick={() => void checkForAppUpdate()} disabled={checkingAppUpdate} className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface-soft)] px-4 text-sm font-semibold text-[var(--ink)] hover:bg-[var(--surface-strong)] disabled:opacity-50"><RefreshCw className={'h-4 w-4 ' + (checkingAppUpdate ? 'animate-spin' : '')} />{checkingAppUpdate ? 'Checking...' : 'Check for Updates'}</button>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <span className="rounded-full border border-[var(--line)] bg-[var(--surface-soft)] px-3 py-1 text-xs font-semibold text-[var(--ink)]">{Capacitor.isNativePlatform() ? 'Android APK' : 'Web PWA'}</span>
            <span className="rounded-full border border-[var(--line)] bg-[var(--surface-soft)] px-3 py-1 text-xs font-semibold text-[var(--muted)]">Stable / Live</span>
          </div>
          {appUpdateStatus && <p role="status" className="mt-3 text-sm text-[var(--muted)]">{appUpdateStatus}</p>}
          {lastAppUpdateCheck && <p className="mt-1 text-xs text-[var(--muted-soft)]">Last checked {new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(lastAppUpdateCheck))}</p>}
          <div className="mt-4 grid gap-2 rounded-2xl border border-[var(--line)] bg-[var(--surface-soft)] p-3 text-xs text-[var(--muted)] sm:grid-cols-2 lg:grid-cols-3">
            <p>Installed web version: <strong className="text-[var(--ink)]">{installedWebVersion}</strong></p>
            <p>Latest web version: <strong className="text-[var(--ink)]">{remoteWebVersion || 'Check for updates'}</strong></p>
            <p>Release build: <strong className="text-[var(--ink)]">{remoteAppManifest ? remoteAppManifest.build : 'Not checked'}</strong></p>
            <p>Commit: <strong className="text-[var(--ink)]">{remoteAppManifest?.commit || 'Not checked'}</strong></p>
            <p>Minimum native version: <strong className="text-[var(--ink)]">{remoteAppManifest?.minNativeVersion ?? 'Not checked'}</strong></p>
          </div>
          {appUpdateAvailable && <div className="mt-4 rounded-2xl border border-[var(--brand-primary)]/30 bg-[var(--brand-tint)] p-4"><div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"><div><p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--brand-primary-active)]">Web update available - {remoteWebVersion || releaseInfo.version}</p><p className="mt-1 text-xs text-[var(--muted)]">This refreshes the app web runtime without reinstalling the Android APK.</p></div><button type="button" onClick={installAppUpdate} className="min-h-10 rounded-xl bg-[var(--brand-primary)] px-4 text-sm font-semibold text-white hover:bg-[var(--brand-primary-active)]">Install &amp; Reload</button></div></div>}
          <div className="mt-5 border-t border-[var(--line)] pt-4"><p className="text-sm font-semibold">Latest release - {releaseInfo.version}</p><p className="mt-1 text-sm leading-6 text-[var(--muted)]">{releaseInfo.brief}</p><button type="button" aria-expanded={showReleaseDetails} onClick={() => setShowReleaseDetails(value => !value)} className="mt-3 text-sm font-semibold text-[var(--brand-primary-active)] hover:underline">{showReleaseDetails ? 'Hide detailed summary' : 'View detailed summary'}</button>{showReleaseDetails && <ul className="mt-3 space-y-2 pl-5 text-sm leading-6 text-[var(--muted)]">{releaseInfo.details.map(detail => <li key={detail} className="list-disc">{detail}</li>)}</ul>}</div>
          </>}
        </section>
        </SettingsPanel>
        <SettingsPanel category="features"><section id="settings-features" className="surface-panel rounded-3xl p-6 md:p-8"><p className="settings-scope"><strong>Applied immediately</strong> Feature switches save separately from your profile.</p>
          <div className="flex items-center justify-between gap-4">
            <div><h2 className="text-xl font-bold">Optional features</h2><p className="text-sm text-slate-400 mt-1">Turn planning tools on only when you want them.</p></div>
            <span className="text-[10px] uppercase tracking-wider text-emerald-300 border border-emerald-400/20 rounded-full px-3 py-1">Personal</span>
          </div>
          <div className="mt-5 flex items-center justify-between gap-4 rounded-2xl border border-white/10 bg-black/10 p-4">
            <div><h3 className="font-semibold">Budgets and envelopes</h3><p className="text-xs text-slate-400 mt-1 max-w-xl">Compare categorized personal expenses with monthly plans. Turning this off hides the page and keeps your saved envelopes.</p></div>
            <LiquidSwitch label="Budgets" checked={Boolean(featureFlags.budgets)} disabled={featureBusy} onCheckedChange={() => void toggleBudgets()} />
          </div>
          <div className="mt-3 flex items-center justify-between gap-4 rounded-2xl border border-white/10 bg-black/10 p-4">
            <div><h3 className="font-semibold">Account health context</h3><p className="text-xs text-slate-400 mt-1 max-w-xl">Set your own liquid-account minimums and credit statement/due days. Optional warnings appear on Accounts; balances and bills are never changed or inferred.</p></div>
            <LiquidSwitch label="Account health context" checked={Boolean(featureFlags.account_health)} disabled={featureBusy} onCheckedChange={() => void toggleAccountHealth()} />
          </div>
          <div className="mt-3 flex items-center justify-between gap-4 rounded-2xl border border-white/10 bg-black/10 p-4">
            <div><h3 className="font-semibold">Calculators</h3><p className="text-xs text-slate-400 mt-1 max-w-xl">Estimate loan payments, compare extra-payoff scenarios, and model savings growth. Inputs are not saved and results do not change your records.</p></div>
            <LiquidSwitch label="Calculators" checked={Boolean(featureFlags.calculators)} disabled={featureBusy} onCheckedChange={() => void toggleCalculators()} />
          </div>

          <div className="mt-3 flex items-center justify-between gap-4 rounded-2xl border border-white/10 bg-black/10 p-4">
            <div><h3 className="font-semibold">Shopping lists</h3><p className="text-xs text-slate-400 mt-1 max-w-xl">Plan items and expected costs. Purchased state stays inside the list and does not post to the ledger.</p></div>
            <LiquidSwitch label="Shopping lists" checked={Boolean(featureFlags.shopping_lists)} disabled={featureBusy} onCheckedChange={() => void toggleShoppingLists()} />
          </div>
          <div className="mt-3 flex items-center justify-between gap-4 rounded-2xl border border-white/10 bg-black/10 p-4">
            <div><h3 className="font-semibold">Financial wellness indicator</h3><p className="text-xs text-slate-400 mt-1 max-w-xl">A private, read-only score based on eligible personal balances and activity. No score is stored; this is not a credit score or financial advice.</p></div>
            <LiquidSwitch label="Financial wellness indicator" checked={Boolean(featureFlags.financial_health_score)} disabled={featureBusy} onCheckedChange={() => void toggleFinancialHealthScore()} />
          </div>
          <div className="mt-3 flex items-center justify-between gap-4 rounded-2xl border border-white/10 bg-black/10 p-4">
            <div><h3 className="font-semibold">Guided page tips</h3><p className="text-xs text-slate-400 mt-1 max-w-xl">Show a short dismissible hint the first time you visit each page on this device.</p></div>
            <LiquidSwitch label="Guided page tips" checked={guidedHelpEnabled} onCheckedChange={toggleGuidedHelp} />
          </div>
          <div className="flex justify-end"><button type="button" disabled={!guidedHelpEnabled || !userId} onClick={() => userId && replayGuidance(userId)} className="rounded-xl border border-white/10 px-3 py-2 text-xs text-slate-300 hover:bg-white/5 disabled:opacity-40">Replay page tips</button></div>
          {featureBusy && <p className="mt-3 text-xs text-slate-400">Saving feature setting…</p>}
          {featureError && <p role="alert" className="mt-3 text-xs text-rose-300">{featureError}</p>}
        </section></SettingsPanel>
        
        {/* Profile Section */}
        <SettingsPanel category="profile">
          <section id="settings-profile" className="surface-panel rounded-3xl p-6 md:p-8 backdrop-blur-sm">
            <p className="settings-scope"><strong>Requires Save</strong> Changes to your profile apply when you save.</p>
            <div className="flex items-center mb-6">
              <div className="w-10 h-10 rounded-xl bg-indigo-500/20 flex items-center justify-center mr-4 border border-indigo-500/20">
                <User className="w-5 h-5 text-indigo-400" />
              </div>
              <div>
                <h2 className="text-xl font-bold">Profile & Identity</h2>
                <p className="text-sm text-slate-400">How you appear to counterparties.</p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-3xl">
              <div className="flex flex-col space-y-1">
                <label htmlFor="settings-full-name" className="text-xs font-semibold tracking-wide text-white/50 uppercase flex justify-between">
                  <span>Full Name</span> {renderUndo('full_name')}
                </label>
                <input 
                  id="settings-full-name" aria-label="Full Name" type="text" value={draftProfile.full_name}
                  onChange={(e) => setDraftProfile({...draftProfile, full_name: e.target.value})}
                  className="w-full bg-black/20 border border-white/10 rounded-xl px-4 py-3 text-white outline-none focus:border-indigo-500/50 transition-colors"
                />
              </div>
              <div className="flex flex-col space-y-1">
                <label htmlFor="settings-username" className="text-xs font-semibold tracking-wide text-white/50 uppercase flex justify-between">
                  <span>Username</span> {renderUndo('username')}
                </label>
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500 font-bold">@</span>
                  <input 
                    id="settings-username" aria-label="Username" type="text" value={draftProfile.username}
                    onChange={(e) => setDraftProfile({...draftProfile, username: e.target.value})}
                    className="w-full bg-black/20 border border-white/10 rounded-xl pl-10 pr-4 py-3 text-white outline-none focus:border-indigo-500/50 transition-colors"
                  />
                </div>
              </div>
            </div>
          </section>
        </SettingsPanel>

        {/* Appearance Section */}
        <SettingsPanel category="appearance">
          <section id="settings-appearance" className="surface-panel rounded-3xl p-6 md:p-8 backdrop-blur-sm">
            <p className="settings-scope"><strong>Theme requires Save</strong> Icon and navigation changes apply immediately.</p>
            <div className="flex items-center mb-6">
              <div className="w-10 h-10 rounded-xl bg-amber-500/20 flex items-center justify-center mr-4 border border-amber-500/20">
                <Palette className="w-5 h-5 text-amber-400" />
              </div>
              <div>
                <h2 className="text-xl font-bold">Appearance</h2>
                <p className="text-sm text-slate-400">Customize the look and feel of your OS.</p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-3xl">
              <div className="flex flex-col space-y-1">
                <label className="text-xs font-semibold tracking-wide text-white/50 uppercase flex justify-between">
                  <span>Theme</span> {renderUndo('theme_mode')}
                </label>
                <LiquidGlassSwitcher activeKey={draftProfile.theme_mode} label="Color theme" className="liquid-theme-switcher">
                  {(['light', 'dark'] as const).map(mode => {
                    const selected = draftProfile.theme_mode === mode
                    const Icon = mode === 'light' ? Sun : Moon
                    return <button key={mode} type="button" {...liquidGlassItemProps(mode, selected, 'flex min-h-24 min-w-24 flex-col items-start justify-between px-4 py-3 text-left')} role="radio" aria-checked={selected} onClick={event => { setTheme(mode, { origin: event.currentTarget }); setDraftProfile({ ...draftProfile, theme_mode: mode }) }}>
                      <Icon className="h-5 w-5 text-[var(--brand-primary)]" />
                      <span className="font-medium">{mode === 'light' ? 'Light' : 'Dark'}</span>
                    </button>
                  })}
                </LiquidGlassSwitcher>
              </div>

              <div className="flex flex-col space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p id="settings-app-icon" className="text-xs font-semibold tracking-wide text-white/50 uppercase">App Icon</p>
                    <p className="mt-1 text-xs text-slate-400">Choose an RR Capital icon. Android changes the launcher icon; web updates this browser’s icon.</p>
                  </div>
                  <span className="shrink-0 rounded-full border border-[var(--line)] bg-[var(--surface-soft)] px-2.5 py-1 text-[10px] font-semibold text-[var(--muted)]">{isNativeRuntime ? 'Android APK' : 'This browser'}</span>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {([
                    { id: 'system', title: 'System Default', caption: 'Adaptive', background: 'bg-white', image: '/android-icons/rr-capital-icon-512.png', imageClass: '' },
                    { id: 'dark', title: 'Dark Inverted', caption: 'Coral + white', background: 'bg-[#cc785c]', image: '/android-icons/rr-capital-icon-dark-512.png', imageClass: '' },
                    { id: 'cream', title: 'Classic Cream', caption: 'Warm canvas', background: 'bg-[#faf9f5]', image: '/android-icons/rr-capital-icon-cream-512.png', imageClass: '' },
                    { id: 'monochrome', title: 'Minimalist', caption: 'Black & white', background: 'bg-white', image: '/android-icons/rr-capital-icon-monochrome-512.png', imageClass: '' },
                  ] satisfies Array<{ id: LauncherIconId; title: string; caption: string; background: string; image: string; imageClass: string }>).map(option => {
                    const selected = launcherIcon === option.id
                    return <button
                      key={option.id}
                      type="button"
                      disabled={launcherIconBusy}
                      aria-pressed={selected}
                      onClick={() => void chooseLauncherIcon(option.id)}
                      className={`group flex min-w-0 items-center gap-2 rounded-2xl border p-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${selected ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)]/10 ring-1 ring-[var(--brand-primary)]/30' : 'border-[var(--line)] bg-[var(--surface-soft)] hover:border-[var(--brand-primary)]/50'}`}
                    >
                      <span className={`relative grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-xl border border-black/10 ${option.background}`}>
                        <img src={option.image} alt="" className={`h-8 w-8 object-contain ${option.imageClass}`} />
                        {selected && <span className="absolute bottom-0.5 right-0.5 grid h-4 w-4 place-items-center rounded-full bg-[var(--brand-primary)] text-white"><Check className="h-3 w-3" /></span>}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-semibold text-[var(--ink)]">{option.title}</span>
                        <span className="mt-0.5 block truncate text-[10px] text-[var(--muted)]">{option.caption}</span>
                      </span>
                    </button>
                  })}
                </div>
                {launcherIconMessage && <p role="status" className="fixed bottom-24 left-1/2 z-[80] -translate-x-1/2 rounded-full border border-[var(--line)] bg-[var(--surface)] px-4 py-2 text-xs font-medium text-[var(--ink)] shadow-xl">{launcherIconMessage}</p>}
              </div>
            </div>
          </section>
      <button id="settings-navigation" type="button" onClick={() => setNavbarModalOpen(true)} className="surface-panel mb-6 flex w-full items-center gap-4 rounded-2xl p-4 text-left transition-colors hover:bg-[var(--surface-strong)] sm:p-5" aria-haspopup="dialog">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[var(--brand-tint)] text-[var(--brand-primary-active)]"><ArrowLeftRight className="h-5 w-5" /></span>
        <span className="min-w-0 flex-1"><span className="block font-semibold">Customize navigation shortcuts</span><span className="mt-1 block text-sm text-[var(--muted)]">{workspace.navbarLayout.mobileSelectedUrls.length}/3 mobile shortcuts · {workspace.navbarLayout.desktopSelectedUrls.length}/10 desktop shortcuts</span></span>
        <ArrowRight className="h-4 w-4 shrink-0 text-[var(--muted)]" />
      </button>

        </SettingsPanel>

        {/* Integrations (AI & Telegram) */}
        <SettingsPanel category="integrations">
          <section id="settings-integrations" className="settings-integrations-workspace">
            <div className="settings-integrations-content">
              <AIConnectionsPanel ownerId={userId} />

              <div id="settings-telegram" className="integration-telegram">
                <div className="integration-telegram-heading"><div><h3>Telegram</h3><p className="ai-muted">{telegramLinked === true ? 'Telegram chat linked. Use the bot to verify or change it.' : telegramLinked === false ? 'Connect your private Telegram chat for alerts.' : 'Telegram link status is unavailable until the security update is applied.'}</p></div><button type="button" onClick={() => void requestTelegramLink()} disabled={telegramBusy} className="integration-telegram-action">{telegramBusy ? 'Working…' : telegramLinked ? 'Relink Telegram' : 'Link Telegram'}</button></div>
                {telegramToken && <div className="integration-telegram-instructions"><p>The bot webhook is verified. Open the bot and tap <strong>Start</strong> within 10 minutes (or send this command):</p><code className="integration-telegram-code">/start {telegramToken}</code><a className="integration-telegram-link" target="_blank" rel="noopener noreferrer" href={`https://t.me/${telegramBotUsername}?start=${encodeURIComponent(telegramToken)}`}>Open @{telegramBotUsername}</a><p>Keep this page open; it will confirm the link automatically. If Telegram only shows a Start button, tap it once in the private chat.</p></div>}
                {telegramWebhookWarning && <p role="status" className="text-sm text-amber-300">{telegramWebhookWarning}</p>}
                {telegramLinkError && <p role="alert" className="text-sm text-rose-300">{telegramLinkError}</p>}
              </div>

              <p className="integration-privacy-note">AI and Telegram connections are saved separately from your profile. Only the details you choose to share are sent to your adviser.</p>
            </div>
          </section>
        <NativeMessagingIntake />
        </SettingsPanel>

        {/* Security & Toggles */}
        <SettingsPanel category="security">
          <section id="settings-security" className="surface-panel rounded-3xl p-6 md:p-8 backdrop-blur-sm">
            <p className="settings-scope"><strong>This device</strong> PIN and Auto-Lock apply immediately. Biometric and passkey changes require Save.</p>
            <div className="flex items-center mb-6">
              <div className="w-10 h-10 rounded-xl bg-amber-500/20 flex items-center justify-center mr-4 border border-amber-500/20">
                <Lock className="w-5 h-5 text-amber-400" />
              </div>
              <div>
                <h2 className="text-xl font-bold">Security Preferences</h2>
                <p className="text-sm text-slate-400">Manage locking and authentication.</p>
              </div>
            </div>

            <div className="max-w-3xl space-y-4">
              
              {/* Auto Lock Control Block */}
              <div id="settings-auto-lock" className="flex flex-col p-4 bg-black/20 border border-white/5 rounded-2xl transition-all">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-bold text-white flex items-center">
                      <Lock className="w-4 h-4 mr-2 text-slate-400" /> Auto-Lock Interface
                    </h3>
                    <p className="text-sm text-slate-400 mt-1">Lock this device after inactivity. An app PIN is required; biometrics can unlock it first.</p>
                  </div>
                  <LiquidSwitch label="Auto-Lock Interface" checked={autoLock} onCheckedChange={toggleAutoLock} />
                </div>

                <div className="mt-4 pt-4 border-t border-white/10 grid grid-cols-1 md:grid-cols-2 gap-4">
                    {autoLock && <div className="flex flex-col space-y-1">
                      <label className="text-xs font-semibold tracking-wide text-white/50 uppercase">Timeout Duration</label>
                      <AppSelect 
                        value={lockTime}
                        onChange={(e) => {
                          setLockTime(e.target.value)
                          localStorage.setItem('financial_os_lock_time', e.target.value)
                        }}
                        className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2.5 text-sm text-white outline-none focus:border-amber-500/50 transition-colors appearance-none"
                      >
                        <option value="1" className="text-slate-900">1 Minute</option>
                        <option value="3" className="text-slate-900">3 Minutes</option>
                        <option value="5" className="text-slate-900">5 Minutes</option>
                        <option value="10" className="text-slate-900">10 Minutes</option>
                      </AppSelect>
                    </div>}
                    
                    <div className="flex flex-col space-y-1">
                      <label htmlFor="settings-app-pin" className="text-xs font-semibold tracking-wide text-white/50 uppercase">4-Digit App PIN</label>
                      <input
                        id="settings-app-pin" type="password" inputMode="numeric" autoComplete="new-password" pattern="[0-9]*" maxLength={4} value={savedPin} disabled={isPinSaving}
                        onChange={(e) => updatePinDraft(e.target.value)}
                        placeholder={hasPinConfigured ? 'Enter to replace' : 'Set 4-digit PIN'}
                        className="w-full text-center tracking-[0.5em] font-black bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-white outline-none focus:border-amber-500/50 transition-colors"
                      />
                      <p className="text-[11px] text-white/45">{hasPinConfigured ? 'A PIN is set. Enter four digits to replace it.' : 'Optional when biometrics and Auto-Lock are off. Required as a biometric fallback.'}</p>
                      {hasPinConfigured && <button type="button" onClick={() => void clearAppPin()} className="self-start text-xs text-rose-300 hover:text-rose-200">Remove app PIN</button>}
                    </div>
                  </div>
              </div>

              {/* WebAuthn / Biometrics Engine */}
              <div id="settings-biometry" className="flex flex-col p-4 bg-black/20 border border-white/5 rounded-2xl transition-all">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-bold text-white flex items-center justify-between">
                      <span className="flex items-center"><Fingerprint className="w-4 h-4 mr-2 text-slate-400" /> Biometric / FaceID Lock</span>
                      <span className="ml-4">{renderUndo('is_biometric_enabled')}</span>
                    </h3>
                    <p className="text-sm text-slate-400 mt-1">{Capacitor.isNativePlatform() ? 'Try fingerprint or face first, then your app PIN if verification is cancelled or fails. Your biometric data stays on this device.' : 'Try this browser’s registered authenticator first, then your app PIN if verification is cancelled or fails.'}</p>
                  </div>
                  <LiquidSwitch
                    label="Biometric / FaceID Lock"
                    checked={draftProfile.is_biometric_enabled}
                    onCheckedChange={(enabled) => void setBiometricEnabled(enabled)}
                  />
                </div>

                {Capacitor.isNativePlatform() && draftProfile.is_biometric_enabled && (
                  <div className="mt-4 rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3 text-sm text-emerald-100/80">
                    Android will display its native fingerprint/face prompt whenever Auto-Lock engages. RR Capital never receives or stores biometric templates.
                  </div>
                )}

                {!Capacitor.isNativePlatform() && draftProfile.is_biometric_enabled && (
                  <div className="mt-4 pt-4 border-t border-white/10 animate-in fade-in">
                    <div className="flex justify-between items-center mb-3">
                      <label className="text-xs font-semibold tracking-wide text-white/50 uppercase">Registered Devices</label>
                      <button 
                        onClick={() => void registerNewDevice()} disabled={isRegisteringPasskey}
                        className="flex items-center text-xs font-bold text-emerald-400 hover:text-emerald-300 transition-colors bg-emerald-500/10 px-2 py-1 rounded-lg"
                      >
                        {isRegisteringPasskey ? <Loader2 className="w-3 h-3 mr-1 animate-spin" aria-hidden="true" /> : <Plus className="w-3 h-3 mr-1" />}{isRegisteringPasskey ? 'Registering...' : 'Add Device'}
                      </button>
                    </div>

                    <p className="mb-3 text-xs text-[var(--muted)]">Passkeys for {window.location.hostname}. Your browser offers its available device authenticators and compatible password managers.</p>
                    {passkeyMessage && <p role="status" className="mb-3 text-xs text-[var(--ink)]">{passkeyMessage}</p>}
                    <div className="space-y-2">
                      {draftProfile.registered_devices.map(device => (
                        <div key={device.id} className="flex items-center justify-between p-3 bg-black/40 border border-white/5 rounded-xl">
                          <div className="flex min-w-0 flex-1 items-center">
                            {(device.name || '').toLowerCase().includes('phone') ? <Smartphone className="w-4 h-4 text-slate-400 mr-3" /> : <Laptop className="w-4 h-4 text-slate-400 mr-3" />}
                            <div className="min-w-0 flex-1">
                              {editingPasskey === device.id ? <div className="flex flex-wrap gap-2"><input autoFocus aria-label="Passkey name" maxLength={80} value={passkeyDraftName} onChange={event => setPasskeyDraftName(event.target.value)} onKeyDown={event => { if(event.key==='Enter'){event.preventDefault();savePasskeyName()} else if(event.key==='Escape')setEditingPasskey(null) }} className="min-w-0 w-full rounded-lg border border-[var(--line)] bg-[var(--surface-soft)] px-2 py-1 text-sm text-[var(--ink)]" /><button type="button" disabled={!passkeyDraftName.trim()} onClick={savePasskeyName} className="text-xs text-[var(--ink)]">Save name</button><button type="button" onClick={()=>setEditingPasskey(null)} className="text-xs text-[var(--muted)]">Cancel rename</button></div> : <><p className="text-sm font-semibold text-white">{device.name || device.provider_name || 'Passkey'}</p><button type="button" disabled={isRegisteringPasskey} aria-label={`Rename passkey ${device.name || device.provider_name || 'Passkey'}`} onClick={()=>{setEditingPasskey(device.id);setPasskeyDraftName(device.name || device.provider_name || 'Passkey')}} className="text-xs text-[var(--muted)] underline underline-offset-2">Rename</button></>}
                              <p className="text-[10px] text-slate-500">{device.added_at ? `Added ${formatIndiaDate(device.added_at)}` : 'Registered passkey'}{device.rp_id ? ` \u00b7 ${device.rp_id}` : ''}</p>
                            </div>
                          </div>
                          <button disabled={isRegisteringPasskey} onClick={() => removeDevice(device.id)} aria-label={`Remove device ${device.name || device.id}`} title="Remove device" className="p-2 text-rose-500 hover:bg-rose-500/10 rounded-lg transition-colors">
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      ))}
                      {draftProfile.registered_devices.length === 0 && (
                        <div className="p-4 text-center border border-dashed border-white/10 rounded-xl">
                          <p className="text-sm text-slate-500">No devices registered. Add this device to use its biometrics or device passcode for Auto-Lock.</p>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="mt-8 p-6 border border-rose-500/30 bg-rose-500/5 rounded-2xl">
              <h3 className="text-rose-400 font-bold mb-2 flex items-center">
                <Trash2 className="w-4 h-4 mr-2" /> Danger Zone
              </h3>
              <p className="text-sm text-slate-400 mb-6">
                Permanently clears every transaction, account, contact, obligation, savings vault and goal, budget, and list. Your login and profile stay. This cannot be undone, and unsynced offline entries on this device are discarded.
              </p>
              <div className="flex flex-col space-y-1 max-w-md">
                <label htmlFor="wipe-confirm" className="text-xs font-semibold tracking-wide text-rose-400/70 uppercase">
                  Type "DELETE" to confirm
                </label>
                <input
                  id="wipe-confirm"
                  type="text"
                  value={wipeConfirmText}
                  onChange={(e) => setWipeConfirmText(e.target.value)}
                  placeholder="DELETE"
                  className="w-full bg-black/20 border border-rose-500/30 rounded-xl px-4 py-3 text-white outline-none focus:border-rose-500 transition-colors"
                />
              </div>
              <button
                type="button"
                onClick={() => void wipeFinancialData()}
                disabled={wipeConfirmText !== 'DELETE' || wipeBusy}
                className="mt-4 px-6 py-2.5 bg-rose-600 hover:bg-rose-500 text-white rounded-xl font-bold transition-all disabled:opacity-30 disabled:hover:bg-rose-600 inline-flex items-center gap-2"
              >
                {wipeBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                Permanently Delete Data
              </button>
              {wipeMessage && <p role="alert" className="mt-3 text-sm text-rose-300">{wipeMessage}</p>}
            </div>
          </section>
        </SettingsPanel>
      </SettingsWorkspace>

      {/* NEW: Sign Out Button */}
      <section className="settings-signout mt-8 pt-4 border-t border-white/10">
        <button
          type="button"
          onClick={() => void signOut()}
          disabled={isSigningOut}
          className="w-full flex items-center justify-center p-4 bg-white/5 hover:bg-rose-500/10 border border-white/10 hover:border-rose-500/20 rounded-2xl text-slate-300 hover:text-rose-400 transition-colors disabled:cursor-wait disabled:opacity-60"
        >
          {isSigningOut ? <Loader2 className="w-5 h-5 mr-3 animate-spin" /> : <LogOut className="w-5 h-5 mr-3" />}
          <span className="font-bold">{isSigningOut ? 'Signing out…' : 'Sign Out of RR Capital'}</span>
        </button>
        {signOutError && <p role="alert" className="mt-3 text-center text-sm text-rose-400">{signOutError}</p>}
        <p className="mt-3 text-center text-xs text-slate-500">Saved offline transactions stay on this browser until they sync or you discard them.</p>
      </section>

    </div>
  )
}

