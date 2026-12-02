type PendingStorage = Pick<Storage, 'length' | 'key' | 'getItem'>

/** Some authorization returns retain code/state but discard callback query flags.
 * Recognise only the Settings return and a locally initiated, unexpired attempt.
 * Never interpret another provider's code as an OpenRouter authorization.
 */
export function isOpenRouterReturn(pathname: string, search: string, ownerId?: string, suppliedStorage?: PendingStorage, now = Date.now()) {
  if (pathname !== '/settings') return false
  const params = new URLSearchParams(search)
  if (params.get('ai_oauth') === 'openrouter') return true // Existing callbacks still receive strict finish validation.
  const code = params.get('code'), state = params.get('state')
  if (!code || !state) return false
  try {
    const storage = suppliedStorage || (typeof window !== 'undefined' ? window.sessionStorage : null)
    if (!storage) return false
    for (let index = 0; index < storage.length; index++) {
      const key = storage.key(index)
      if (!key?.startsWith('rr-ai-openrouter-') || ownerId && key !== `rr-ai-openrouter-${ownerId}`) continue
      let pending
      try { pending = JSON.parse(storage.getItem(key) || 'null') } catch { continue }
      if (pending && key === `rr-ai-openrouter-${pending.owner}` && (!ownerId || pending.owner === ownerId) && pending.state === state && !pending.headless && Number.isFinite(pending.expires) && pending.expires > now && typeof pending.verifier === 'string' && /^[\w-]{43,128}$/.test(pending.verifier)) return true
    }
  } catch { /* Unavailable browser storage cannot authorise a return. */ }
  return false
}
