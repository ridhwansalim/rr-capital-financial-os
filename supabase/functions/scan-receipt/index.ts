import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"
import { aiProvider, providerRequest, providerText, parseReceiptResult, type AIConnection } from '../_shared/aiProviders.ts'
import { readReceiptPayload } from "../_shared/receiptPayload.ts"

const supabaseUrl = Deno.env.get("SUPABASE_URL")!
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
})

const allowedOrigins = new Set([
  "https://financial-os-orcin-ten.vercel.app",
  "http://localhost:5173",
  "https://localhost",
  "capacitor://localhost",
])

function corsHeaders(origin: string | null): HeadersInit {
  const headers: Record<string, string> = { "Vary": "Origin" }
  if (origin && allowedOrigins.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin
    headers["Access-Control-Allow-Headers"] = "authorization, apikey, content-type, x-client-info"
    headers["Access-Control-Allow-Methods"] = "POST, OPTIONS"
    headers["Access-Control-Max-Age"] = "86400"
  }
  return headers
}

function jsonResponse(body: unknown, status: number, headers: HeadersInit): Response {
  return Response.json(body, { status, headers })
}

serve(async (req) => {
  const origin = req.headers.get("origin")
  const headers = corsHeaders(origin)

  if (req.method === "OPTIONS") {
    if (origin && !allowedOrigins.has(origin)) return new Response(null, { status: 403, headers })
    return new Response(null, { status: 204, headers })
  }
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405, headers)
  if (origin && !allowedOrigins.has(origin)) return jsonResponse({ error: "Origin not allowed" }, 403, headers)

  const authorization = req.headers.get("authorization") || ""
  const bearer = /^Bearer\s+([\x21-\x7e]+)$/i.exec(authorization)
  if (!bearer) return jsonResponse({ error: "Sign in to scan a receipt." }, 401, headers)

  // Validate the caller with Supabase Auth even though this route has no gateway JWT requirement.
  // This also lets browser preflight requests reach the explicit CORS handler above.
  const { data: { user }, error: authError } = await supabase.auth.getUser(bearer[1])
  if (authError || !user) return jsonResponse({ error: "Sign in to scan a receipt." }, 401, headers)

  const parsed = await readReceiptPayload(req)
  if (!parsed.ok) {
    return jsonResponse({ error: parsed.status === 413
      ? "Receipt image must be smaller than 8 MB."
      : "Choose a supported receipt image." }, parsed.status, headers)
  }
  const payload = parsed.value

  const { data: allowed, error: quotaError } = await supabase.rpc("consume_receipt_scan_quota", {
    p_user_id: user.id,
  })
  if (quotaError) {
    console.error("Receipt scan quota check failed", quotaError.code || "unknown")
    return jsonResponse({ error: "Receipt scanning is temporarily unavailable." }, 503, headers)
  }
  if (allowed !== true) return jsonResponse({ error: "Scan limit reached. Try again in a minute." }, 429, headers)

  let connection: AIConnection
  let secret: string | null
  if (payload.connectionId) {
    const result = await supabase.from('ai_connections').select('id,provider,label,model,auth_method,endpoint,supports_images,enabled,priority,reasoning_effort').eq('owner_id',user.id).eq('id',payload.connectionId).maybeSingle()
    if(result.error || !result.data || !result.data.enabled) return jsonResponse({error:'AI connection unavailable.',code:'connection_unavailable'},409,headers)
    connection=result.data as AIConnection
    if(!connection.supports_images || aiProvider(connection.provider)?.family==='local')return jsonResponse({error:'Choose an image-capable cloud connection.',code:'unsupported'},409,headers)
    const keyResult=await supabase.rpc('get_ai_connection_secret',{p_owner:user.id,p_connection:connection.id})
    secret=keyResult.error?null:keyResult.data
  } else {
    const keyResult=await supabase.rpc('get_user_gemini_key',{p_user_id:user.id})
    secret=keyResult.error?null:keyResult.data
    connection={id:'legacy',provider:'gemini',label:'Gemini',model:'gemini-3.8-flash',auth_method:'api_key',endpoint:null,supports_images:true,enabled:true,priority:0}
  }
  if(typeof secret!=='string'||!secret.trim())return jsonResponse({error:'Connect an AI in Settings to scan receipts.',code:'connection_unavailable'},409,headers)
  try {
    const request=providerRequest(connection,secret.trim(),payload)
    const response=await fetch(request.url,{method:'POST',headers:request.headers,body:JSON.stringify(request.body),signal:AbortSignal.timeout(14_000),redirect:'error'})
    if(!response.ok)return jsonResponse({error:'This AI is unavailable. Trying the next connection.',code:'provider_failed'},502,headers)
    const result=parseReceiptResult(providerText(connection.provider,await response.json()))
    return jsonResponse({...result,connection:{id:connection.id,label:connection.label,provider:connection.provider}},200,headers)
  } catch {
    return jsonResponse({error:'This AI could not read the receipt. Trying the next connection.',code:'provider_failed'},502,headers)
  }
})
