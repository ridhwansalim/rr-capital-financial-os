import { providerRequest, providerText, type AIConnection } from './aiProviders.ts'

export type VerificationResult = { status: 'verified' | 'failed' | 'unknown'; checkedAt: string; latencyMs: number; failure: string | null; scope: 'cloud' | 'device' }
export function connectionTestRequest(connection: AIConnection, key: string) {
  const request = providerRequest(connection, key)
  // Text checks do not require JSON mode, image support, tools or user records.
  if (connection.provider === 'gemini') (request.body as Record<string, unknown>).generationConfig = { maxOutputTokens: 512 }
  if (connection.provider === 'ollama') (request.body as Record<string, unknown>).options = { num_predict: 128 }
  return request
}
export function hasVerificationText(provider: string, value: unknown) {
  try {
    const response = value as Record<string, any>
    if (provider === 'openai' && response?.status && response.status !== 'completed') return false
    if (provider === 'gemini' && !(response?.candidates?.[0]?.content?.parts || []).some((p: any) => !p.thought && typeof p.text === 'string' && p.text.trim())) return false
    const text = providerText(provider, value)
    return typeof text === 'string' && text.trim().length > 0 && text.length <= 32000
  } catch { return false }
}
export function verificationFailure(status: number) {
  if (status === 401 || status === 403) return 'access'
  if (status === 402) return 'billing'
  if (status === 429) return 'rate_limit'
  if (status === 400 || status === 404 || status === 422) return 'model'
  return 'unavailable'
}
export function verificationMessage(failure?: string | null) {
  switch (failure) {
    case 'access': return 'Access denied. Reconnect or check this model’s permissions.'
    case 'billing': return 'Check your provider credits or billing.'
    case 'rate_limit': return 'Provider rate limit reached. Try again later.'
    case 'model': return 'This model could not accept the test. Choose another model or check access.'
    case 'timeout': return 'No response before the timeout. Connection status is unknown.'
    case 'empty': return 'No text response received. Model access is not verified.'
    case 'unavailable': return 'Provider could not be reached. Connection status is unknown.'
    default: return 'Text response verified. Images and web research have not been tested.'
  }
}
export function verificationFingerprint(c: AIConnection) {
  return JSON.stringify([c.id, c.provider, c.model, c.reasoning_effort || null, c.auth_method, c.endpoint, c.verification_revision || ''])
}
