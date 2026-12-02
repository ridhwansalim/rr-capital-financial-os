import { passkeyProviders } from './passkeyProviders'
/** Browser passkey metadata. Existing records may contain only an ID and name. */
export type RegisteredWebAuthnCredential = {
  id: string
  aaguid?: string
  provider_name?: string
  name?: string
  added_at?: string
  rp_id?: string
  origin?: string
  transports?: AuthenticatorTransport[]
  attachment?: string | null
}

const validTransports = new Set<AuthenticatorTransport>(['internal', 'hybrid', 'usb', 'nfc', 'ble'])

export function decodeCredentialId(value: string): ArrayBuffer {
  const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(binary, character => character.charCodeAt(0)).buffer
}

export function encodeCredentialId(value: ArrayBuffer): string {
  let binary = ''
  new Uint8Array(value).forEach(byte => { binary += String.fromCharCode(byte) })
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

export function canonicalCredentialId(value: string): string {
  try { return encodeCredentialId(decodeCredentialId(value)) } catch { return '' }
}

export function uniqueRegisteredCredentials(value: unknown): RegisteredWebAuthnCredential[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  return value.filter((device): device is RegisteredWebAuthnCredential => {
    if (!device || typeof device !== 'object' || typeof device.id !== 'string') return false
    const id = canonicalCredentialId(device.id)
    if (!id || seen.has(id)) return false
    seen.add(id)
    return true
  })
}

export function credentialsForCurrentSite(value: unknown): RegisteredWebAuthnCredential[] {
  return uniqueRegisteredCredentials(value).filter(device => !device.rp_id || device.rp_id === window.location.hostname)
}

export function credentialDescriptors(value: unknown): PublicKeyCredentialDescriptor[] {
  return credentialsForCurrentSite(value).map(device => {
    const transports = Array.isArray(device.transports) ? device.transports.filter(value => validTransports.has(value)) : []
    return { id: decodeCredentialId(device.id), type: 'public-key', ...(transports.length ? { transports } : {}) }
  })
}

/** Stable owner handle + exclusions let each provider reject an existing passkey. */
export async function registerBrowserPasskey(ownerId: string, username: string, displayName: string, existing: unknown, signal: AbortSignal): Promise<RegisteredWebAuthnCredential> {
  if (!window.PublicKeyCredential || !navigator.credentials) throw new Error('This browser does not support passkeys.')
  const userId = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`rr-capital:${ownerId}`))
  const challenge = crypto.getRandomValues(new Uint8Array(32))
  const credential = await navigator.credentials.create({ signal, publicKey: {
    challenge,
    rp: { name: 'RR Capital' },
    user: { id: userId, name: username || ownerId, displayName: displayName || 'RR Capital user' },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
    excludeCredentials: credentialDescriptors(existing),
    extensions: { credProps: true },
    timeout: 60_000,
    attestation: 'none',
  } })
  if (!(credential instanceof PublicKeyCredential) || !(credential.response instanceof AuthenticatorAttestationResponse)) throw new Error('The authenticator did not create a valid passkey.')
  const clientData = JSON.parse(new TextDecoder().decode(credential.response.clientDataJSON)) as { type?: string; origin?: string; challenge?: string }
  if (clientData.type !== 'webauthn.create' || clientData.origin !== window.location.origin || clientData.challenge !== encodeCredentialId(challenge.buffer)) throw new Error('The passkey response did not match this registration.')
  const id = encodeCredentialId(credential.rawId)
  if (!id) throw new Error('The authenticator returned an empty credential ID.')
  if (credentialsForCurrentSite(existing).some(device => canonicalCredentialId(device.id) === id)) throw new DOMException('This authenticator is already registered.', 'InvalidStateError')
  return {
    ...passkeyProvider(credential.response), id, added_at: new Date().toISOString(), rp_id: window.location.hostname, origin: window.location.origin,
    transports: (typeof credential.response.getTransports === 'function' ? credential.response.getTransports() : []).filter(value => validTransports.has(value as AuthenticatorTransport)) as AuthenticatorTransport[],
    attachment: credential.authenticatorAttachment,
  }
}

/** Attested credential data begins with a 16-byte provider/model identifier. */
export function passkeyProvider(response: AuthenticatorAttestationResponse): { aaguid?: string; provider_name: string } {
  try {
    const bytes = new Uint8Array(response.getAuthenticatorData())
    if (bytes.length >= 53 && (bytes[32] & 0x40)) {
      const hex = Array.from(bytes.slice(37,53), b => b.toString(16).padStart(2,'0')).join('')
      const aaguid = `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`
      return { aaguid, provider_name: passkeyProviders[aaguid] || 'Passkey' }
    }
  } catch { /* Older clients may omit provider information. */ }
  return { provider_name: 'Passkey' }
}
