import React, { useState, useEffect, useCallback, useRef } from 'react'
import { Lock, Delete, Fingerprint } from 'lucide-react'
import { hasAppPinConfigured, migrateLegacyAppPin, verifyAppPin } from '../lib/appPin'
import { Capacitor } from '@capacitor/core'
import { BiometryError, BiometryErrorType } from '@aparajita/capacitor-biometric-auth'
import { App as CapacitorApp } from '@capacitor/app'
import { supabase } from '../lib/supabase'
import { authenticateWithBiometrics, isBiometricEnabledForOwner } from '../lib/biometrics'

// WebAuthn Helper to decode saved hardware keys
const base64ToArrayBuffer = (base64: string) => {
  const binaryString = atob(base64)
  const bytes = new Uint8Array(binaryString.length)
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i)
  }
  return bytes.buffer
}

const arrayBufferToBase64 = (buffer: ArrayBuffer) => {
  let binary = ''
  for (const byte of new Uint8Array(buffer)) binary += String.fromCharCode(byte)
  return btoa(binary)
}

const bytesToBase64Url = (bytes: Uint8Array) => {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function readRegisteredDevices(): Array<{ id: string }> {
  try {
    const devices: unknown = JSON.parse(localStorage.getItem('financial_os_devices') || '[]')
    if (!Array.isArray(devices)) return []
    return devices.filter((device): device is { id: string } => Boolean(device && typeof device.id === 'string'))
  } catch {
    return []
  }
}

export function AutoLockProvider({ children }: { children: React.ReactNode }) {
  const [isLocked, setIsLocked] = useState(false)
  const [pinInput, setPinInput] = useState('')
  const [error, setError] = useState(false)
  const [hasBiometrics, setHasBiometrics] = useState(false)
  const biometricPromptInFlight = useRef(false)
  const autoPromptAttemptedForLock = useRef(false)

  const checkLockState = useCallback(() => {
    const isAutoLockEnabled = localStorage.getItem('financial_os_autolock') === 'true'
    const lockTimeMinutes = parseInt(localStorage.getItem('financial_os_lock_time') || '3', 10)
    const lastActive = localStorage.getItem('financial_os_last_active')
    const hasValidPin = hasAppPinConfigured()
    if (isAutoLockEnabled && (hasValidPin || hasBiometrics) && lastActive) {
      const timePassed = Date.now() - parseInt(lastActive, 10)
      if (timePassed > (lockTimeMinutes * 60 * 1000)) {
        setIsLocked(true)
      }
    }
  }, [hasBiometrics])

  useEffect(() => {
    void migrateLegacyAppPin().catch(() => {
      console.error('Could not upgrade the stored app PIN')
    })

    const handleActivity = () => {
      if (!isLocked) localStorage.setItem('financial_os_last_active', Date.now().toString())
    }

    checkLockState()
    handleActivity()

    window.addEventListener('mousemove', handleActivity)
    window.addEventListener('keydown', handleActivity)
    window.addEventListener('touchstart', handleActivity)
    window.addEventListener('click', handleActivity)

    const interval = setInterval(checkLockState, 5000)

    if (Capacitor.isNativePlatform()) {
      void supabase.auth.getSession().then(async ({ data }) => {
        setHasBiometrics(data.session?.user.id ? await isBiometricEnabledForOwner(data.session.user.id) : false)
      }).catch(() => setHasBiometrics(false))
    } else {
      const devices = readRegisteredDevices()
      const isBioEnabled = localStorage.getItem('financial_os_bio_enabled') === 'true'
      setHasBiometrics(isBioEnabled && devices.length > 0)
    }

    const syncNativeBiometry = (event: Event) => {
      const enabled = (event as CustomEvent<{ enabled?: boolean }>).detail?.enabled === true
      if (!enabled) { setHasBiometrics(false); return }
      void supabase.auth.getSession().then(async ({ data }) => {
        setHasBiometrics(data.session?.user.id ? await isBiometricEnabledForOwner(data.session.user.id) : false)
      }).catch(() => setHasBiometrics(false))
    }
    window.addEventListener('rr:native-biometry-enabled', syncNativeBiometry)

    let wasBackgrounded = false
    const lockNativeSession = async () => {
      const { data } = await supabase.auth.getSession()
      const ownerId = data.session?.user.id
      const shouldLock = ownerId ? await isBiometricEnabledForOwner(ownerId) : false
      setHasBiometrics(shouldLock)
      if (shouldLock) setIsLocked(true)
      else if (!ownerId) setIsLocked(false)
    }

    let appStateListener: ReturnType<typeof CapacitorApp.addListener> | undefined
    if (Capacitor.isNativePlatform()) {
      void lockNativeSession()
      appStateListener = CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        if (!isActive) {
          wasBackgrounded = true
          return
        }
        if (!wasBackgrounded) return
        wasBackgrounded = false
        checkLockState()
        void lockNativeSession()
      })
    }

    return () => {
      window.removeEventListener('mousemove', handleActivity)
      window.removeEventListener('keydown', handleActivity)
      window.removeEventListener('touchstart', handleActivity)
      window.removeEventListener('click', handleActivity)
      window.removeEventListener('rr:native-biometry-enabled', syncNativeBiometry)
      void appStateListener?.then(listener => listener.remove())
      clearInterval(interval)
    }
  }, [isLocked, checkLockState])

  const handlePinPress = async (digit: string) => {
    if (pinInput.length < 4) {
      const newPin = pinInput + digit
      setPinInput(newPin)
      setError(false)
      
      if (newPin.length === 4) {
        try {
          if (await verifyAppPin(newPin)) {
            setIsLocked(false)
            setPinInput('')
            localStorage.setItem('financial_os_last_active', Date.now().toString())
            return
          }
          setError(true)
          setTimeout(() => setPinInput(''), 500)
        } catch {
          setError(true)
          setTimeout(() => setPinInput(''), 500)
        }
      }
    }
  }

  const handleDelete = () => {
    setPinInput(prev => prev.slice(0, -1))
    setError(false)
  }

  const handleAccountPasswordFallback = async () => {
    const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' })
    if (signOutError) {
      setError(true)
      return
    }
    setIsLocked(false)
    setPinInput('')
    localStorage.removeItem('financial_os_last_active')
  }

  // Hardware WebAuthn Request
  const triggerBiometricUnlock = async () => {
    // Android may report both a cold-start session and an app-resume event.
    // Keep those lifecycle paths from opening overlapping BiometricPrompts.
    if (biometricPromptInFlight.current) return
    biometricPromptInFlight.current = true
    try {
      if (Capacitor.isNativePlatform()) {
        await authenticateWithBiometrics('Unlock your RR Capital workspace')
        setIsLocked(false)
        setPinInput('')
        setError(false)
        localStorage.setItem('financial_os_last_active', Date.now().toString())
        return
      }

      const savedDevices = readRegisteredDevices()
      if (savedDevices.length === 0) return

      const challenge = window.crypto.getRandomValues(new Uint8Array(32))
      const allowCredentials = savedDevices.map((d) => ({
        id: base64ToArrayBuffer(d.id),
        type: 'public-key' as const
      }))

      const assertion = await navigator.credentials.get({
        publicKey: {
          challenge,
          allowCredentials,
          userVerification: "required",
          timeout: 60000
        }
      })

      if (!(assertion instanceof PublicKeyCredential)) throw new Error('The authenticator returned an invalid response.')
      if (!(assertion.response instanceof AuthenticatorAssertionResponse)) throw new Error('The authenticator response was incomplete.')
      if (!savedDevices.some(device => device.id === arrayBufferToBase64(assertion.rawId))) {
        throw new Error('The response did not match a registered device.')
      }

      const response = assertion.response
      const clientData = JSON.parse(new TextDecoder().decode(response.clientDataJSON)) as {
        type?: string
        origin?: string
        challenge?: string
      }
      if (clientData.type !== 'webauthn.get' || clientData.origin !== window.location.origin || clientData.challenge !== bytesToBase64Url(challenge)) {
        throw new Error('The authenticator response did not match this unlock request.')
      }

      const authenticatorData = new Uint8Array(response.authenticatorData)
      if (authenticatorData.length < 37 || (authenticatorData[32] & 0x05) !== 0x05 || response.signature.byteLength === 0) {
        throw new Error('The device did not confirm user verification.')
      }

      const expectedRpIdHash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(window.location.hostname)))
      const rpIdHash = authenticatorData.subarray(0, 32)
      if (expectedRpIdHash.some((value, index) => value !== rpIdHash[index])) {
        throw new Error('The response came from a different relying party.')
      }

      setIsLocked(false)
      setPinInput('')
      localStorage.setItem('financial_os_last_active', Date.now().toString())
    } catch (authError) {
      if (authError instanceof BiometryError && [BiometryErrorType.userCancel, BiometryErrorType.appCancel, BiometryErrorType.systemCancel].includes(authError.code)) return
      console.warn('Biometric authentication failed')
      setError(true)
      setTimeout(() => setError(false), 800)
    } finally {
      biometricPromptInFlight.current = false
    }
  }

  // Prompt once for each lock transition. If the user cancels, the explicit
  // fingerprint button remains available without immediately reopening it.
  useEffect(() => {
    if (!isLocked) {
      autoPromptAttemptedForLock.current = false
      return
    }
    if (!hasBiometrics || autoPromptAttemptedForLock.current) return
    autoPromptAttemptedForLock.current = true
    void triggerBiometricUnlock()
  }, [isLocked, hasBiometrics])

  if (isLocked) {
    const hasPin = hasAppPinConfigured()
    return (
      <div className="fixed inset-0 z-[9999] flex flex-col items-center justify-center bg-black/80 backdrop-blur-3xl text-white transition-all">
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
