import { supabase } from './supabase'
import { runAIPriority, providerRequest, providerText, parseReceiptResult, type AIConnection, type AIAttempt } from '../../supabase/functions/_shared/aiProviders.ts'
import { connectionTestRequest, hasVerificationText, verificationFailure, type VerificationResult } from '../../supabase/functions/_shared/aiVerification.ts'
export { verificationFingerprint, verificationMessage, type VerificationResult } from '../../supabase/functions/_shared/aiVerification.ts'
export { AI_PROVIDERS, aiProvider, validateLocalEndpoint, type AIConnection } from '../../supabase/functions/_shared/aiProviders.ts'

const visibleConnectionErrors = new Set([
  'Enter a persona of 1 to 2000 characters.',
  'Could not save your adviser persona. Please retry.',
  'Choose a reasoning level supported by this model.',
  'Reasoning options are not published for this connection.',
  'Connection verification is temporarily unavailable. Please retry.',
  'Verification limit reached. Try again later.',
  'Connection changed during verification. Test it again.',
  'Connection unavailable.',
  'Connection expired or did not match this account. Connect again.',
  'Enter a valid model ID from your provider or local server.',
  'Could not reach your model server.',
  'AI connections are temporarily unavailable. Please retry.',
  'AI connections are unavailable. Please retry.',
  'Connections changed. Refresh before reordering.',
  'Could not save this AI connection. Check the connection details and try again.',
  'OpenRouter authorization expired or was declined. Connect again.',
  'Enter a provider key before loading models.',
  'Could not load models. Check your provider access or enter a model ID.',
  'Use HTTPS for a server on another device. HTTP is supported only on localhost.',
  'Use a server URL without credentials, query parameters or fragments.',
  'Sign in again before managing AI connections.',
])
export function aiConnectionErrorMessage(error: unknown) {
  return error instanceof Error && visibleConnectionErrors.has(error.message) ? error.message : 'Could not complete this AI connection action. Check the connection and retry.'
}

export async function manageAI(body: Record<string, unknown>, signal?: AbortSignal, expectedOwner?: string) {
  const {data:{session}}=await supabase.auth.getSession()
  if(!session || expectedOwner && session.user.id!==expectedOwner)throw new Error('Sign in again before managing AI connections.')
  const result = await supabase.functions.invoke('manage-ai-connections', { body, signal, headers: { Authorization: `Bearer ${session.access_token}` } })
  signal?.throwIfAborted()
  if (result.error) {
    let message = 'AI connections are unavailable. Please retry.'
    try { const data = await (result.error.context as Response)?.json(); if (typeof data?.error === 'string') message = data.error } catch { /* No backend diagnostics or submitted credentials reflected. */ }
    if (body.action === 'authorize-local' && [401,403,429,503].includes((result.error.context as Response)?.status)) throw Object.assign(new Error(message), { stopRouting: true })
    throw new Error(message)
  }
  return result.data
}
export async function loadAIConnections(signal?: AbortSignal): Promise<AIConnection[]> {
  const result = await supabase.functions.invoke('manage-ai-connections', { body: { action: 'list' }, signal })
  if (!result.error) {
    if (!Array.isArray(result.data?.connections)) throw new Error('AI connection list could not be loaded.')
    return result.data.connections
  }
  // Older deployed backend remains usable during the rollout. A failed modern
  // list must never resurrect a deliberately disabled/removed connection.
  if ((result.error.context as Response)?.status !== 404) throw new Error('AI connections could not be loaded. Retry before scanning.')
  const legacy = await supabase.functions.invoke('manage-gemini-key', { body: { action: 'status' }, signal })
  if (legacy.error) throw new Error('AI connections could not be loaded.')
  return legacy.data?.configured ? [{ id: 'legacy', provider: 'gemini', label: 'Gemini', model: 'gemini-3.8-flash', auth_method: 'api_key', endpoint: null, supports_images: true, enabled: true, priority: 0 }] : []
}

/** Exact-connection check. Deliberately no priority routing or fallback. */
export async function verifyAIConnection(connection: AIConnection, signal: AbortSignal, expectedOwner: string): Promise<VerificationResult> {
  const data = await manageAI({ action: 'verify', id: connection.id }, signal, expectedOwner)
  signal.throwIfAborted()
  if (connection.auth_method !== 'local') {
    if (!['verified', 'failed', 'unknown'].includes(data?.status) || data.scope !== 'cloud') throw new Error('Connection verification is temporarily unavailable. Please retry.')
    if ((await supabase.auth.getSession()).data.session?.user.id !== expectedOwner) throw new Error('Sign in again before managing AI connections.')
    signal.throwIfAborted()
    return data as VerificationResult
  }
  if (data?.allowed !== true || data.revision !== connection.verification_revision) throw new Error('Connection changed during verification. Test it again.')
  const start = performance.now()
  let status: VerificationResult['status'] = 'unknown', failure: string | null = 'unavailable'
  const timeout = AbortSignal.timeout(20_000)
  const combined = AbortSignal.any([signal, timeout])
  try {
    const request = connectionTestRequest(connection, '')
    const response = await fetch(request.url, { method: 'POST', headers: request.headers, body: JSON.stringify(request.body), signal: combined, credentials: 'omit', redirect: 'error' })
    if (!response.ok) { failure = verificationFailure(response.status); status = response.status >= 500 ? 'unknown' : 'failed' }
    else if (!hasVerificationText(connection.provider, await response.json())) { status = 'failed'; failure = 'empty' }
    else { status = 'verified'; failure = null }
  } catch { failure = timeout.aborted ? 'timeout' : 'unavailable' }
  signal.throwIfAborted()
  const current = await supabase.auth.getSession()
  if (current.data.session?.user.id !== expectedOwner) throw new Error('Sign in again before managing AI connections.')
  // Local results belong only to this device and this exact configuration.
  const latest = (await loadAIConnections(signal)).find(c => c.id === connection.id)
  if (!latest || JSON.stringify([latest.provider,latest.model,latest.endpoint,latest.verification_revision]) !== JSON.stringify([connection.provider,connection.model,connection.endpoint,connection.verification_revision])) throw new Error('Connection changed during verification. Test it again.')
  return { status, checkedAt: new Date().toISOString(), latencyMs: Math.round(performance.now() - start), failure, scope: 'device' }
}

export async function scanReceiptAI(image: { mimeType: string; imageBase64: string }, signal: AbortSignal, onAttempt: (attempt: AIAttempt) => void) {
  const { data: { session } } = await supabase.auth.getSession()
  const ownerId = session?.user.id
  if (!ownerId) throw new Error('Sign in again before scanning.')
  const connections = await loadAIConnections(signal)
  const result = await runAIPriority(connections, async (connection, attemptSignal) => {
    const current = await supabase.auth.getSession()
    if (current.data.session?.user.id !== ownerId) throw new Error('stop_routing')
    if (connection.auth_method === 'local') {
      await manageAI({ action: 'authorize-local', id: connection.id }, attemptSignal, ownerId)
      const request = providerRequest(connection, '', image)
      const response = await fetch(request.url, { method: 'POST', headers: request.headers, body: JSON.stringify(request.body), signal: attemptSignal, credentials: 'omit', redirect: 'error' })
      if (!response.ok) throw new Error('provider_failed')
      return parseReceiptResult(providerText(connection.provider, await response.json()))
    }
    const { data, error } = await supabase.functions.invoke('scan-receipt', { body: { ...image, ...(connection.id !== 'legacy' ? { connectionId: connection.id } : {}) }, signal: attemptSignal, headers: { Authorization: `Bearer ${session.access_token}` } })
    if (error) {
      const status = (error.context as Response)?.status
      if ([401,403,400,413,429,503].includes(status)) throw Object.assign(new Error(status === 401 || status === 403 ? 'Sign in again before scanning.' : status === 429 ? 'This scan limit has been reached. Try again later.' : status === 400 || status === 413 ? 'Choose a supported receipt image smaller than 8 MB.' : 'This scan service is temporarily unavailable. Please retry.'), { stopRouting: true })
      throw new Error('provider_failed')
    }
    return parseReceiptResult(data)
  }, { signal, images: true, timeoutMs: 15_000, onAttempt })
  const after = await supabase.auth.getSession()
  if (after.data.session?.user.id !== ownerId) throw new Error('Sign in again before scanning.')
  signal.throwIfAborted()
  return result
}

export function openRouterPendingKey(owner: string) { return `rr-ai-openrouter-${owner}` }
export async function createOpenRouterAuthorization(owner: string, connection: Omit<AIConnection, 'id' | 'priority'> & { id?: string }, headless = false) {
  const random = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(48)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')
  const verifier = random(), state = random()
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))
  const challenge = btoa(String.fromCharCode(...digest)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')
  sessionStorage.setItem(openRouterPendingKey(owner), JSON.stringify({ owner, verifier, state, connection, expires: Date.now() + 600_000, headless }))
  const url = new URL('https://openrouter.ai/auth')
  url.searchParams.set('code_challenge', challenge); url.searchParams.set('code_challenge_method', 'S256'); url.searchParams.set('key_label', 'RR Capital')
  if (!headless) { url.searchParams.set('callback_url', `${window.location.origin}/settings`); url.searchParams.set('state', state) }
  return url.toString()
}
export async function finishOpenRouterAuthorization(owner: string, code: string, state?: string, headless = false) {
  const key = openRouterPendingKey(owner)
  let pending: any
  try { pending = JSON.parse(sessionStorage.getItem(key) || 'null') } catch { /* handled below */ }
  if (!pending || pending.owner !== owner || pending.expires < Date.now() || pending.headless !== headless || (!headless && pending.state !== state)) { sessionStorage.removeItem(key); throw new Error('Connection expired or did not match this account. Connect again.') }
  sessionStorage.removeItem(key)
  return manageAI({ action: 'openrouter-exchange', code, verifier: pending.verifier, connection: pending.connection }, undefined, owner)
}
