import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { readBoundedJson } from '../_shared/boundedJson.ts'
import { type AIConnection } from '../_shared/aiProviders.ts'
import { adviceRequest, adviceResult, parseAdviceInput, supportsAdviceResearch, adviserPersona } from '../_shared/financialAdvice.ts'

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } })
const origins = new Set(['https://financial-os-orcin-ten.vercel.app', 'http://localhost:5173', 'https://localhost', 'capacitor://localhost'])
serve(async req => {
  const origin = req.headers.get('origin')
  const headers: Record<string, string> = { Vary: 'Origin', 'Cache-Control': 'no-store', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
  if (origin && origins.has(origin)) headers['Access-Control-Allow-Origin'] = origin
  const reply = (body: unknown, status = 200) => Response.json(body, { status, headers })
  if (origin && !origins.has(origin)) return reply({ error: 'Origin not allowed' }, 403)
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405)
  const bearer = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') || '')
  if (!bearer) return reply({ error: 'Sign in before asking your adviser.' }, 401)
  const { data: { user }, error: authError } = await db.auth.getUser(bearer[1])
  if (authError || !user) return reply({ error: 'Sign in before asking your adviser.' }, 401)
  const bounded = await readBoundedJson(req, 120_000)
  if (!bounded.ok) return reply({ error: 'Invalid advice request.' }, bounded.status)
  let input
  try { input = parseAdviceInput(bounded.value) } catch { return reply({ error: 'Invalid advice request.' }, 400) }
  const body = bounded.value as Record<string, unknown>
  if (typeof body.connectionId !== 'string' || !/^[\da-f-]{36}$/i.test(body.connectionId)) return reply({ error: 'Invalid connection.' }, 400)
  const { data, error } = await db.from('ai_connections').select('id,provider,label,model,auth_method,endpoint,supports_images,enabled,priority,reasoning_effort').eq('owner_id', user.id).eq('id', body.connectionId).eq('enabled', true).maybeSingle()
  if (error) return reply({ error: 'Advice is temporarily unavailable.' }, 503)
  if (!data) return reply({ error: 'Connection unavailable.' }, 409)
  const connection = data as AIConnection
  if (input.research && !supportsAdviceResearch(connection.provider)) return reply({ error: 'Research is unavailable on this connection.' }, 409)
  const quota = await db.rpc('consume_financial_advice_quota', { p_user_id: user.id })
  if (quota.error) return reply({ error: 'Advice is temporarily unavailable.' }, 503)
  if (quota.data !== true) return reply({ error: 'Advice limit reached. Try again later.' }, 429)
  // Local inference is authorised here, but the request goes from the user's
  // device to their server. This endpoint never fetches a client-supplied host.
  const profile = await db.from('profiles').select('ai_persona').eq('id',user.id).maybeSingle()
  if(profile.error)return reply({error:'Advice is temporarily unavailable.'},503)
  const persona=adviserPersona(profile.data?.ai_persona)
  if (connection.auth_method === 'local') return reply({ allowed: true, persona })
  const secret = await db.rpc('get_ai_connection_secret', { p_owner: user.id, p_connection: connection.id })
  if (secret.error || typeof secret.data !== 'string' || !secret.data) return reply({ error: 'Connection unavailable.' }, 409)
  try {
    const request = adviceRequest(connection, secret.data, input, persona)
    const controller = new AbortController()
    const abort = () => controller.abort()
    req.signal.addEventListener('abort', abort, { once: true })
    const timeout = setTimeout(abort, 40_000)
    try {
      const response = await fetch(request.url, { method: 'POST', headers: request.headers, body: JSON.stringify(request.body), redirect: 'error', signal: controller.signal })
      if (!response.ok) return reply({ error: 'This AI is unavailable. Trying the next connection.' }, 502)
      return reply(adviceResult(connection.provider, await response.json(), input.research))
    } finally { clearTimeout(timeout); req.signal.removeEventListener('abort', abort) }
  } catch { return reply({ error: 'This AI could not complete the request. Trying the next connection.' }, 502) }
})
