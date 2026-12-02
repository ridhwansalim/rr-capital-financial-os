import {applyFreshProfileReset} from '../lib/freshProfileReset'
import React, { useState, useEffect, useCallback, useRef } from 'react'
import { Lock, Delete, Fingerprint } from 'lucide-react'
import { hasAppPinConfigured, migrateLegacyAppPin, verifyAppPin } from '../lib/appPin'
import { Capacitor } from '@capacitor/core'
import { BiometryError, BiometryErrorType } from '@aparajita/capacitor-biometric-auth'
import { App as CapacitorApp } from '@capacitor/app'
import { supabase } from '../lib/supabase'
import { authenticateWithBiometrics, authenticateWithRegisteredWebAuthn, getActiveBiometricAuthentication, hasHandledBiometricFailure, isBiometricEnabledForOwner } from '../lib/biometrics'

function readRegisteredDevices(): Array<{ id: string }> {
  try {
    const devices: unknown = JSON.parse(localStorage.getItem('financial_os_devices') || '[]')
    if (!Array.isArray(devices)) return []
    return devices.filter((device): device is { id: string } => Boolean(device && typeof device.id === 'string'))
  } catch {
    return []
  }
}

function AutoBiometricPrompt({ onPrompt }: { onPrompt: () => void }) {
  const promptRef = useRef(onPrompt)
  promptRef.current = onPrompt

  useEffect(() => {
    promptRef.current()
  }, [])

  return null
}

export function AutoLockProvider({ children }: { children: React.ReactNode }) {
  const [isLocked, setIsLocked] = useState(false)
  const [pinInput, setPinInput] = useState('')
  const [error, setError] = useState(false)
  const [hasBiometrics, setHasBiometrics] = useState(false)
  const pinValueRef = useRef(''), pinBusyRef = useRef(false), pinRevision = useRef(0)
  const pinResetTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const isPrompting = useRef(false)
  const biometricPromptBackgrounded = useRef(false)
  const biometricUnlockGeneration = useRef(0)
  const isLockedRef = useRef(isLocked)
  const isAuthenticated = useRef(!isLocked)
  isLockedRef.current = isLocked

  const setLocked = useCallback((locked: boolean) => {
    if (isLockedRef.current !== locked) {
      pinRevision.current++; pinValueRef.current = ''; pinBusyRef.current = false; setPinInput('')
      if (pinResetTimer.current) clearTimeout(pinResetTimer.current)
    }
    isLockedRef.current = locked
    isAuthenticated.current = !locked
    setIsLocked(locked)
    if (locked) window.dispatchEvent(new Event('rr:workspace-locked'))
  }, [])

  useEffect(()=>{
    let live=true
    const check=async()=>{
      const session=await supabase.auth.getSession(),owner=session.data.session?.user.id
      if(!owner||!live)return
      try{if(await applyFreshProfileReset(owner)){if(!live)return;biometricUnlockGeneration.current++;setHasBiometrics(false);setLocked(false);setError(false)}}catch{/* Offline or failed checks never disable an existing lock. */}
    }
    void check()
    const subscription=supabase.auth.onAuthStateChange(()=>{setTimeout(()=>{if(live)void check()},0)})
    window.addEventListener('focus',check)
    return()=>{live=false;subscription.data.subscription.unsubscribe();window.removeEventListener('focus',check)}
  },[setLocked])

  const checkLockState = useCallback(() => {
    const isAutoLockEnabled = localStorage.getItem('financial_os_autolock') === 'true'
    const lockTimeMinutes = parseInt(localStorage.getItem('financial_os_lock_time') || '3', 10)
    const lastActive = localStorage.getItem('financial_os_last_active')
    const hasValidPin = hasAppPinConfigured()
    if (isAutoLockEnabled && (hasValidPin || hasBiometrics) && lastActive) {
      const timePassed = Date.now() - parseInt(lastActive, 10)
      if (timePassed > (lockTimeMinutes * 60 * 1000)) {
        setLocked(true)
      }
    }
  }, [hasBiometrics, setLocked])
  const checkLockStateRef = useRef(checkLockState)
  checkLockStateRef.current = checkLockState

  useEffect(() => {
    void supabase.auth.getSession().then(async ({data})=>{
      const owner=data.session?.user.id
      if(owner && await applyFreshProfileReset(owner))return
      await migrateLegacyAppPin()
    }).catch(() => { console.error('Could not upgrade the stored app PIN') })

    const handleActivity = () => {
      if (!isLockedRef.current) localStorage.setItem('financial_os_last_active', Date.now().toString())
    }

    checkLockStateRef.current()
    handleActivity()

    window.addEventListener('mousemove', handleActivity)
    window.addEventListener('keydown', handleActivity)
    window.addEventListener('touchstart', handleActivity)
    window.addEventListener('click', handleActivity)

    const interval = setInterval(() => checkLockStateRef.current(), 5000)

    if (!Capacitor.isNativePlatform()) {
      const devices = readRegisteredDevices()
      const isBioEnabled = localStorage.getItem('financial_os_bio_enabled') === 'true'
      setHasBiometrics(isBioEnabled && devices.length > 0)
    }

    return () => {
      window.removeEventListener('mousemove', handleActivity)
      window.removeEventListener('keydown', handleActivity)
      window.removeEventListener('touchstart', handleActivity)
      window.removeEventListener('click', handleActivity)
      clearInterval(interval)
    }
  }, [])

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    let disposed = false
    let wasBackgrounded = false
    let externalBiometricAuthentication: Promise<void> | null = null

    const refreshNativeSession = async (lockOnResume: boolean) => {
      const unlockGenerationAtStart = biometricUnlockGeneration.current
      const { data } = await supabase.auth.getSession()
      const ownerId = data.session?.user.id
      const enabled = ownerId ? await isBiometricEnabledForOwner(ownerId) : false
      if (disposed || isPrompting.current || getActiveBiometricAuthentication() || unlockGenerationAtStart !== biometricUnlockGeneration.current) return

      setHasBiometrics(enabled)
      if (!ownerId) setLocked(false)
      else if (enabled && lockOnResume) setLocked(true)
    }

    const syncNativeBiometry = (event: Event) => {
      const enabled = (event as CustomEvent<{ enabled?: boolean }>).detail?.enabled === true
      if (!enabled) { setHasBiometrics(false); return }
      void refreshNativeSession(false).catch(() => setHasBiometrics(false))
    }
    window.addEventListener('rr:native-biometry-enabled', syncNativeBiometry)

    let biometricAppStateListener: ReturnType<typeof CapacitorApp.addListener> | undefined
    void refreshNativeSession(true).catch(() => setHasBiometrics(false))
    biometricAppStateListener = CapacitorApp.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) {
        wasBackgrounded = true
        if (isPrompting.current || isLockedRef.current) biometricPromptBackgrounded.current = true
        else externalBiometricAuthentication = getActiveBiometricAuthentication()
        return
      }
      if (!wasBackgrounded) return
      wasBackgrounded = false
      const externalAuthentication = externalBiometricAuthentication
      externalBiometricAuthentication = null
      if (externalAuthentication) {
        // A vault/settings verification can briefly background Android. Reuse
        // its successful device check. A failed foreground vault check may
        // continue into its own PIN challenge without a second workspace lock.
        void externalAuthentication.then(() => { biometricUnlockGeneration.current++; return refreshNativeSession(false) }, () => refreshNativeSession(!hasHandledBiometricFailure(externalAuthentication))).catch(() => undefined)
        return
      }
      if (biometricPromptBackgrounded.current) {
        biometricPromptBackgrounded.current = false
        return
      }
      checkLockStateRef.current()
      void refreshNativeSession(true).catch(() => setHasBiometrics(false))
    })

    return () => {
      disposed = true
      window.removeEventListener('rr:native-biometry-enabled', syncNativeBiometry)
      void biometricAppStateListener?.then(listener => listener.remove())
    }
  }, [setLocked])

  const handlePinPress = async (digit: string) => {
    if (!isLockedRef.current || pinBusyRef.current || !/^\d$/.test(digit) || pinValueRef.current.length >= 4) return
    const value = pinValueRef.current + digit
    pinValueRef.current = value; setPinInput(value); setError(false)
    if (value.length !== 4) return
    pinBusyRef.current = true
    const revision = pinRevision.current
    try {
      const valid = await verifyAppPin(value)
      if (revision !== pinRevision.current || !isLockedRef.current) return
      if (valid) { setLocked(false); localStorage.setItem('financial_os_last_active', Date.now().toString()); return }
      setError(true)
    } catch { if (revision === pinRevision.current) setError(true) }
    if (revision === pinRevision.current) pinResetTimer.current = setTimeout(() => {
      if (revision !== pinRevision.current) return
      pinValueRef.current = ''; setPinInput(''); pinBusyRef.current = false
    }, 500)
  }

  const handleDelete = () => {
    if (pinBusyRef.current) return
    pinValueRef.current = pinValueRef.current.slice(0,-1)
    setPinInput(pinValueRef.current); setError(false)
  }
  const pinActions = useRef({ press: handlePinPress, remove: handleDelete })
  pinActions.current = { press: handlePinPress, remove: handleDelete }
  useEffect(() => {
    if (!isLocked || !hasAppPinConfigured()) return
    const keyboard = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing || event.repeat) return
      if (/^\d$/.test(event.key)) { event.preventDefault(); event.stopPropagation(); void pinActions.current.press(event.key) }
      else if (event.key === 'Backspace' || event.key === 'Delete') { event.preventDefault(); event.stopPropagation(); pinActions.current.remove() }
    }
    window.addEventListener('keydown', keyboard, true)
    return () => window.removeEventListener('keydown', keyboard, true)
  }, [isLocked])
  useEffect(() => () => { pinRevision.current++; if(pinResetTimer.current)clearTimeout(pinResetTimer.current) }, [])

  const handleAccountPasswordFallback = async () => {
    const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' })
    if (signOutError) {
      setError(true)
      return
    }
    setLocked(false)
    setPinInput('')
    localStorage.removeItem('financial_os_last_active')
  }

  // Hardware WebAuthn Request
  const triggerBiometricUnlock = async () => {
    // Android may report both a cold-start session and an app-resume event.
    // Keep those lifecycle paths from opening overlapping BiometricPrompts.
    if (isAuthenticated.current || !isLockedRef.current || !hasBiometrics || isPrompting.current) return
    isPrompting.current = true
    try {
      if (Capacitor.isNativePlatform()) {
        await authenticateWithBiometrics('Unlock your RR Capital workspace')
        biometricUnlockGeneration.current += 1
        isAuthenticated.current = true
        setLocked(false)
        setPinInput('')
        setError(false)
        localStorage.setItem('financial_os_last_active', Date.now().toString())
        return
      }

      const savedDevices = readRegisteredDevices()
      if (savedDevices.length === 0) return

      await authenticateWithRegisteredWebAuthn('Unlock your RR Capital workspace', savedDevices)

      biometricUnlockGeneration.current += 1
      isAuthenticated.current = true
      setLocked(false)
      setPinInput('')
      localStorage.setItem('financial_os_last_active', Date.now().toString())
    } catch (authError) {
      if (authError instanceof BiometryError && [BiometryErrorType.userCancel, BiometryErrorType.appCancel, BiometryErrorType.systemCancel].includes(authError.code)) return
      console.warn('Biometric authentication failed')
      setError(true)
      setTimeout(() => setError(false), 800)
    } finally {
      isPrompting.current = false
    }
  }

  if (isLocked) {
    const hasPin = hasAppPinConfigured()
    return (
      <div className="fixed inset-0 z-[9999] flex flex-col items-center justify-center bg-black/80 backdrop-blur-3xl text-white transition-all">
        {hasBiometrics && <AutoBiometricPrompt onPrompt={() => { void triggerBiometricUnlock() }} />}
        <div className="flex flex-col items-center animate-in zoom-in-95 duration-300 w-full max-w-sm px-6">
          <div className="w-16 h-16 bg-emerald-500/20 rounded-full flex items-center justify-center mb-6 border border-emerald-500/30">
            <Lock className="w-8 h-8 text-emerald-400" />
          </div>
          <h2 className="text-2xl font-bold mb-2">App Locked</h2>
          <p className="text-slate-400 mb-8 text-sm">{hasPin ? 'Enter your app PIN or use this device’s screen lock.' : 'Unlock with this device’s screen lock. Your phone may ask for a fingerprint, face, or device passcode.'}</p>
          
          {hasPin && <div className="flex space-x-6 mb-10">
            {[...Array(4)].map((_, i) => (
              <div 
                key={i}
                className={`w-4 h-4 rounded-full transition-all duration-200 ${
                  i < pinInput.length ? 'bg-emerald-400 scale-125 shadow-[0_0_15px_rgba(52,211,153,0.5)]' : 'bg-white/10'
                } ${error ? 'bg-rose-500 animate-bounce' : ''}`}
              />
            ))}
          </div>}

          {hasPin && <div className="grid grid-cols-3 gap-6 w-full max-w-[260px]">
            {[1, 2, 3, 4, 5, 6, 7, 8, 9].map(num => (
              <button
                key={num} onClick={() => void handlePinPress(num.toString())}
                className="w-16 h-16 rounded-full bg-white/5 hover:bg-white/15 flex items-center justify-center text-2xl font-semibold transition-colors border border-white/5 mx-auto"
              >
                {num}
              </button>
            ))}
            
            {hasBiometrics ? (
              <button
                onClick={triggerBiometricUnlock}
                className="w-16 h-16 rounded-full bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-400 flex items-center justify-center transition-colors border border-emerald-500/30 mx-auto shadow-[0_0_15px_rgba(52,211,153,0.2)]"
              >
                <Fingerprint className="w-7 h-7" />
              </button>
            ) : <div />}
            
            <button
              onClick={() => void handlePinPress('0')}
              className="w-16 h-16 rounded-full bg-white/5 hover:bg-white/15 flex items-center justify-center text-2xl font-semibold transition-colors border border-white/5 mx-auto"
            >
              0
            </button>
            <button
              onClick={handleDelete}
              className="w-16 h-16 rounded-full bg-white/5 hover:bg-white/15 flex items-center justify-center transition-colors border border-white/5 text-slate-400 hover:text-white mx-auto"
            >
              <Delete className="w-6 h-6" />
            </button>
          </div>}
          {!hasPin && hasBiometrics && <button
            onClick={triggerBiometricUnlock}
            className="rounded-xl bg-emerald-500/20 px-5 py-3 text-emerald-300 border border-emerald-500/30"
          ><Fingerprint className="inline w-5 h-5 mr-2" />Use device screen lock</button>}
          <button type="button" onClick={() => void handleAccountPasswordFallback()} className="mt-5 text-sm text-white/70 underline underline-offset-4 hover:text-white">
            Cancel unlock and use account password
          </button>
        </div>
      </div>
    )
  }

  return <>{children}</>
}
