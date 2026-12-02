import { supabase } from './supabase'
import { loadAIConnections } from './aiConnections'
import { runAIPriority, type AIAttempt } from '../../supabase/functions/_shared/aiProviders.ts'
import { adviceRequest, adviceResult, parseAdviceInput, supportsAdviceResearch, type AdviceInput, type AdviceResult } from '../../supabase/functions/_shared/financialAdvice.ts'
export { ADVICE_TOPICS, type AdviceMessage, type AdviceResult } from '../../supabase/functions/_shared/financialAdvice.ts'

export async function askFinancialAdviser(value: AdviceInput, signal: AbortSignal, onAttempt: (a: AIAttempt) => void) {
  const input = parseAdviceInput(value)
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) throw Object.assign(new Error('Sign in before asking your adviser.'), { stopRouting: true })
  const owner = session.user.id
  const connections = (await loadAIConnections(signal)).filter(c => c.id !== 'legacy')
  if (!connections.some(c => c.enabled)) throw new Error('Connect an AI in Settings to ask your adviser.')
  if (input.research && !connections.some(c => c.enabled && supportsAdviceResearch(c.provider))) throw new Error('Live research needs an enabled OpenAI or OpenRouter connection. Turn research off for general advice.')
  const eligible = input.research ? connections.filter(c => supportsAdviceResearch(c.provider)) : connections
  const result = await runAIPriority(eligible, async (connection, attemptSignal): Promise<AdviceResult> => {
    if ((await supabase.auth.getSession()).data.session?.user.id !== owner) throw new Error('stop_routing')
    const { data, error } = await supabase.functions.invoke('financial-advice', { body: { ...input, connectionId: connection.id }, signal: attemptSignal, headers: { Authorization: `Bearer ${session.access_token}` } })
    if (error) {
      const status = (error.context as Response)?.status
      if ([400,401,403,413,429,503].includes(status)) throw Object.assign(new Error(status === 401 || status === 403 ? 'Sign in before asking your adviser.' : status === 429 ? 'Advice limit reached. Try again later.' : 'Advice is temporarily unavailable. Please retry.'), { stopRouting: true })
      throw new Error('provider_failed')
    }
    if (connection.auth_method === 'local') {
      if (data?.allowed !== true) throw new Error('provider_failed')
      const request = adviceRequest(connection, '', input, data.persona)
      const response = await fetch(request.url, { method: 'POST', headers: request.headers, body: JSON.stringify(request.body), signal: attemptSignal, credentials: 'omit', redirect: 'error' })
      if (!response.ok) throw new Error('provider_failed')
      return adviceResult(connection.provider, await response.json(), false)
    }
    if (typeof data?.text !== 'string' || !data.text.trim() || !Array.isArray(data.sources) || input.research && !data.researched) throw new Error('invalid_output')
    return data as AdviceResult
  }, { signal, timeoutMs: 45_000, onAttempt })
  if ((await supabase.auth.getSession()).data.session?.user.id !== owner) throw new Error('stop_routing')
  signal.throwIfAborted()
  return result
}

const visible = new Set(['Connect an AI in Settings to ask your adviser.', 'Live research needs an enabled OpenAI or OpenRouter connection. Turn research off for general advice.', 'Sign in before asking your adviser.', 'Advice limit reached. Try again later.', 'Advice is temporarily unavailable. Please retry.'])
export function adviserError(error: unknown, research: boolean) {
  return error instanceof Error && visible.has(error.message) ? error.message : research ? 'Your connections could not return sourced research. Check their access or turn research off for general advice.' : 'Your AI connections could not answer. Check their model access or try again.'
}
