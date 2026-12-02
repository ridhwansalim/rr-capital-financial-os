import { credentialDescriptors, credentialsForCurrentSite, decodeCredentialId, encodeCredentialId, type RegisteredWebAuthnCredential } from './webauthn'
import { Capacitor } from '@capacitor/core'
import { registerPlugin } from '@capacitor/core'
import { AndroidBiometryStrength, BiometricAuth, type CheckBiometryResult } from '@aparajita/capacitor-biometric-auth'

const NativeBiometricPreference = registerPlugin<{
  setEnabled(options: { ownerId: string; enabled: boolean }): Promise<void>
  isEnabled(options: { ownerId: string }): Promise<{ enabled: boolean }>
}>('BiometricPreference')

export interface BiometricAvailability {
  isAvailable: boolean
  biometryType: CheckBiometryResult['biometryType'] | 'none'
  isEnrolled: boolean
  reason?: string
}

export async function checkBiometricAvailability(): Promise<BiometricAvailability> {
  if (!Capacitor.isNativePlatform()) {
    return { isAvailable: false, biometryType: 'none', isEnrolled: false, reason: 'Native biometric authentication is available in the installed app.' }
  }

  const result = await BiometricAuth.checkBiometry()
  const hardwareAvailable = result.biometryTypes.length > 0
  return {
    isAvailable: hardwareAvailable,
    biometryType: result.biometryType,
    isEnrolled: result.isAvailable,
    reason: result.reason || (hardwareAvailable && !result.isAvailable ? 'No fingerprint or face is enrolled on this device.' : undefined),
  }
}

let activeBiometricAuthentication: Promise<void> | null = null
export function getActiveBiometricAuthentication(): Promise<void> | null { return activeBiometricAuthentication }
const handledBiometricFailures = new WeakSet<Promise<void>>()
export function hasHandledBiometricFailure(request: Promise<void>): boolean { return handledBiometricFailures.has(request) }

export function authenticateWithBiometrics(reason: string, onFailure?: () => Promise<boolean>): Promise<void> {
  if (activeBiometricAuthentication) return activeBiometricAuthentication
  const request = BiometricAuth.authenticate({
    reason,
    cancelTitle: 'Use PIN / Password',
    allowDeviceCredential: true,
    androidTitle: 'RR Capital',
    androidSubtitle: reason,
    androidConfirmationRequired: false,
    androidBiometryStrength: AndroidBiometryStrength.weak,
  }).then(() => undefined).catch(async cause => {
    // A foreground caller can provide its own PIN challenge. Remember this
    // only for this exact prompt, so unrelated background locks stay intact.
    try { if (await onFailure?.()) handledBiometricFailures.add(request) } catch { /* Preserve normal resume locking. */ }
    throw cause
  })
  activeBiometricAuthentication = request
  void request.finally(() => { if (activeBiometricAuthentication === request) activeBiometricAuthentication = null }).catch(() => undefined)
  return request
}

function readRegisteredWebAuthnCredentials(): Array<{ id: string }> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem('financial_os_devices') || '[]')
    return Array.isArray(value) ? value.filter((device): device is { id: string } => Boolean(device && typeof device === 'object' && typeof (device as { id?: unknown }).id === 'string')) : []
  } catch {
    return []
  }
}

/** Reuses the locally registered platform credential for a sensitive PWA reveal. */
export async function authenticateWithRegisteredWebAuthn(reason: string, ownerCredentials?: RegisteredWebAuthnCredential[]): Promise<void> {
  if (!window.PublicKeyCredential || !navigator.credentials) throw new Error('This browser does not support device authentication.')
  const credentials = credentialsForCurrentSite(ownerCredentials ?? readRegisteredWebAuthnCredentials())
  if (!credentials.length) throw new Error('No trusted device is registered. Set an app PIN in Settings to reveal vault balances.')

  const challenge = crypto.getRandomValues(new Uint8Array(32))
  const assertion = await navigator.credentials.get({
    publicKey: {
      challenge,
      allowCredentials: credentialDescriptors(credentials),
      userVerification: 'required',
      timeout: 60_000,
    },
  })
  if (!(assertion instanceof PublicKeyCredential) || !(assertion.response instanceof AuthenticatorAssertionResponse)) {
    throw new Error('Device authentication did not return a valid response.')
  }
  const credentialId = encodeCredentialId(assertion.rawId)
  if (!credentials.some(credential => encodeCredentialId(decodeCredentialId(credential.id)) === credentialId)) throw new Error('The response did not match a registered device.')

  const clientData = JSON.parse(new TextDecoder().decode(assertion.response.clientDataJSON)) as { type?: string; origin?: string; challenge?: string }
  if (clientData.type !== 'webauthn.get' || clientData.origin !== window.location.origin || clientData.challenge !== encodeCredentialId(challenge.buffer)) {
    throw new Error('The device authentication response did not match this request.')
  }
  const authenticatorData = new Uint8Array(assertion.response.authenticatorData)
  if (authenticatorData.length < 37 || (authenticatorData[32] & 0x05) !== 0x05 || assertion.response.signature.byteLength === 0) {
    throw new Error('The device did not confirm user verification.')
  }
  const expectedHash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(window.location.hostname)))
  if (expectedHash.some((byte, index) => byte !== authenticatorData[index])) throw new Error('The authenticator belongs to a different site.')
  void reason
}

/**
 * Persists only the owner-scoped opt-in flag. Biometric templates and the
 * cryptographic authentication remain managed by Android's BiometricPrompt;
 * RR Capital never stores biometric material in web storage.
 */
export async function enableBiometricForOwner(ownerId: string): Promise<void> {
  if (!ownerId || !Capacitor.isNativePlatform()) throw new Error('Native biometric storage is unavailable.')
  await NativeBiometricPreference.setEnabled({ ownerId, enabled: true })
}

export async function disableBiometricForOwner(ownerId: string): Promise<void> {
  if (!ownerId || !Capacitor.isNativePlatform()) return
  await NativeBiometricPreference.setEnabled({ ownerId, enabled: false })
}

export async function isBiometricEnabledForOwner(ownerId: string): Promise<boolean> {
  if (!ownerId || !Capacitor.isNativePlatform()) return false
  const result = await NativeBiometricPreference.isEnabled({ ownerId })
  return result.enabled === true
}
