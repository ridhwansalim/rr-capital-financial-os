import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { readBoundedJson } from '../_shared/boundedJson.ts'
import { aiProvider, validateLocalEndpoint, type AIConnection } from '../_shared/aiProviders.ts'
import { connectionTestRequest, hasVerificationText, verificationFailure, type VerificationResult } from '../_shared/aiVerification.ts'
import { modelOption } from '../_shared/aiModelOptions.ts'
import { adviserPersona } from '../_shared/financialAdvice.ts'
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } })
const origins = new Set(['https://financial-os-orcin-ten.vercel.app', 'http://localhost:5173', 'https://localhost', 'capacitor://localhost'])
let routerModels: {expires:number;rows:Record<string,any>[]} | null = null
async function openRouterModels() {
  if(routerModels && routerModels.expires>Date.now())return routerModels.rows
  const response=await fetch('https://openrouter.ai/api/v1/models',{signal:AbortSignal.timeout(10_000),redirect:'error'})
  if(!response.ok)throw new Error('catalog_unavailable')
  const payload=await response.json()
  if(!Array.isArray(payload.data))throw new Error('catalog_unavailable')
  routerModels={expires:Date.now()+300_000,rows:payload.data};return payload.data as Record<string,any>[]
}
serve(async req => {
  const origin = req.headers.get('origin')
  const headers: Record<string,string> = { Vary: 'Origin', 'Cache-Control': 'no-store', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
  if (origin && origins.has(origin)) headers['Access-Control-Allow-Origin'] = origin
  const respond = (body: unknown, status = 200) => Response.json(body, { status, headers })
  if (origin && !origins.has(origin)) return respond({ error: 'Origin not allowed' },403)
  if (req.method === 'OPTIONS') return new Response(null,{status:204,headers})
  if (req.method !== 'POST') return respond({error:'Method not allowed'},405)
  const bearer = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') || '')
  if (!bearer) return respond({error:'Sign in to manage AI connections.'},401)
  const {data:{user},error:authError}=await db.auth.getUser(bearer[1])
  if(authError || !user)return respond({error:'Sign in to manage AI connections.'},401)
  const input=await readBoundedJson(req,12_000)
  if(!input.ok)return respond({error:'Invalid request.'},input.status)
  const body=input.value as Record<string,any>
  if(!body || typeof body!=='object'||Array.isArray(body))return respond({error:'Invalid request.'},400)
  try {
    if(body.action==='list') {
      const {data,error}=await db.from('ai_connections').select('id,provider,label,model,auth_method,endpoint,supports_images,enabled,priority,reasoning_effort,verification_revision,verification_status,verification_checked_at,verification_latency_ms,verification_failure').eq('owner_id',user.id).order('priority').order('created_at')
      if(error)throw error
      const profile=await db.from('profiles').select('ai_persona').eq('id',user.id).maybeSingle()
      if(profile.error)throw profile.error
      return respond({connections:data,persona:adviserPersona(profile.data?.ai_persona)})
    }
    if(body.action==='save-persona') {
      if(typeof body.persona!=='string'||!body.persona.trim()||body.persona.trim().length>2000)return respond({error:'Enter a persona of 1 to 2000 characters.'},400)
      const persona=body.persona.trim()
      const result=await db.from('profiles').update({ai_persona:persona}).eq('id',user.id).select('ai_persona').single()
      if(result.error)return respond({error:'Could not save your adviser persona. Please retry.'},503)
      return respond({persona:result.data.ai_persona,saved:true})
    }
    if(body.action==='verify') {
      if(typeof body.id!=='string'||!/^[\da-f-]{36}$/i.test(body.id))return respond({error:'Invalid connection.'},400)
      const {data,error}=await db.from('ai_connections').select('id,provider,label,model,auth_method,endpoint,supports_images,enabled,priority,reasoning_effort,verification_revision').eq('id',body.id).eq('owner_id',user.id).maybeSingle()
      if(error)return respond({error:'Connection verification is temporarily unavailable. Please retry.'},503)
      if(!data)return respond({error:'Connection unavailable.'},404)
      const connection=data as AIConnection
      const quota=await db.rpc('consume_financial_advice_quota',{p_user_id:user.id})
      if(quota.error)return respond({error:'Connection verification is temporarily unavailable. Please retry.'},503)
      if(quota.data!==true)return respond({error:'Verification limit reached. Try again later.'},429)
      if(connection.auth_method==='local')return respond({allowed:true,revision:connection.verification_revision})
      const secret=await db.rpc('get_ai_connection_secret',{p_owner:user.id,p_connection:connection.id})
      if(secret.error)return respond({error:'Connection verification is temporarily unavailable. Please retry.'},503)
      const started=performance.now()
      let status:VerificationResult['status']='unknown',failure:string|null='unavailable'
      if(typeof secret.data!=='string'||!secret.data){status='failed';failure='access'}
      else {
        const abort=new AbortController();let timedOut=false
        const cancel=()=>abort.abort();req.signal.addEventListener('abort',cancel,{once:true})
        const timer=setTimeout(()=>{timedOut=true;abort.abort()},20_000)
        try {
          const request=connectionTestRequest(connection,secret.data)
          const response=await fetch(request.url,{method:'POST',headers:request.headers,body:JSON.stringify(request.body),signal:abort.signal,redirect:'error'})
          if(!response.ok){failure=verificationFailure(response.status);status=response.status>=500?'unknown':'failed'}
          else if(!hasVerificationText(connection.provider,await response.json())){status='failed';failure='empty'}
          else {status='verified';failure=null}
        } catch {status='unknown';failure=timedOut?'timeout':'unavailable'}
        finally {clearTimeout(timer);req.signal.removeEventListener('abort',cancel)}
      }
      if(req.signal.aborted)return respond({error:'Verification cancelled.'},499)
      const latency=Math.min(180000,Math.round(performance.now()-started))
      const saved=await db.rpc('record_ai_connection_check',{p_owner:user.id,p_connection:connection.id,p_revision:connection.verification_revision,p_status:status,p_latency:latency,p_failure:failure})
      if(saved.error)return respond({error:'Connection verification is temporarily unavailable. Please retry.'},503)
      if(saved.data!==true)return respond({error:'Connection changed during verification. Test it again.'},409)
      return respond({status,checkedAt:new Date().toISOString(),latencyMs:latency,failure,scope:'cloud'})
    }
    if(body.action==='models') {
      if (body.id && (typeof body.id!=='string'||!/^[\da-f-]{36}$/i.test(body.id)))return respond({error:'Invalid connection.'},400)
      const provider=aiProvider(body.provider)
      if(!provider || provider.family==='local')return respond({error:'Use your local server to list models.'},400)
      let key=typeof body.apiKey==='string'?body.apiKey.trim():''
      if(body.id) {
        const {data}=await db.from('ai_connections').select('id,provider').eq('owner_id',user.id).eq('id',body.id).maybeSingle()
        if(!data || data.provider!==provider.id)return respond({error:'Connection unavailable.'},404)
        const credential=await db.rpc('get_ai_connection_secret',{p_owner:user.id,p_connection:body.id});key=credential.data||''
      }
      if(provider.id!=='openrouter' && (!key || key.length>4096 || /[\r\n]/.test(key)))return respond({error:'Enter a provider key before loading models.'},400)
      const auth:Record<string,string>={}
      if(provider.id==='gemini')auth['x-goog-api-key']=key
      else if(provider.id==='anthropic'){auth['x-api-key']=key;auth['anthropic-version']='2023-06-01'}
      else if(key)auth.Authorization=`Bearer ${key}`
      let payload:Record<string,any>
      if(provider.id==='openrouter')payload={data:await openRouterModels()}
      else {
        const result=await fetch(`${provider.base}/models`,{headers:auth,signal:AbortSignal.timeout(10_000),redirect:'error'})
        if(!result.ok)return respond({error:'Could not load models. Check your provider access or enter a model ID.'},400)
        payload=await result.json()
      }
      const models=(payload.data||payload.models||[]).filter((m:Record<string,any>)=>{
        if(provider.id==='gemini')return !Array.isArray(m.supportedGenerationMethods)||m.supportedGenerationMethods.includes('generateContent')
        if(provider.id==='openrouter')return (!Array.isArray(m.architecture?.output_modalities)||m.architecture.output_modalities.includes('text'))&&!/embed|rerank|moderation|classifier|span-01|guard/i.test(String(m.id||''))
        return m.capabilities?.completion_chat!==false&&!/embedding|whisper|tts|dall-e|moderation|realtime|transcribe|image|audio/i.test(String(m.id||m.name||''))
      }).slice(0,1000).map((m:Record<string,any>)=>modelOption(m,provider.id)).filter((m:Record<string,any>)=>m.id)
      return respond({models})
    }
    if(body.action==='reorder') {
      if(!Array.isArray(body.ids)||body.ids.length>24||body.ids.some((id:unknown)=>typeof id!=='string'||!/^[\da-f-]{36}$/i.test(id)))return respond({error:'Invalid connection order.'},400)
      const {data,error}=await db.rpc('reorder_ai_connections',{p_owner:user.id,p_ids:body.ids})
      if(error||data!==true)return respond({error:'Connections changed. Refresh before reordering.'},409)
      return respond({saved:true})
    }
    if(body.action==='authorize-local') {
      if(typeof body.id!=='string'||!/^[\da-f-]{36}$/i.test(body.id))return respond({error:'Invalid connection.'},400)
      const {data}=await db.from('ai_connections').select('id').eq('id',body.id).eq('owner_id',user.id).eq('auth_method','local').eq('enabled',true).maybeSingle()
      if(!data)return respond({error:'Local connection unavailable.'},409)
      const quota=await db.rpc('consume_receipt_scan_quota',{p_user_id:user.id})
      if(quota.error)return respond({error:'This scan service is temporarily unavailable. Please retry.'},503)
      if(quota.data!==true)return respond({error:'This scan limit has been reached. Try again later.'},429)
      return respond({allowed:true})
    }
    if(body.action==='delete') {
      if(typeof body.id!=='string'||!/^[\da-f-]{36}$/i.test(body.id))return respond({error:'Invalid connection.'},400)
      const {data,error}=await db.rpc('remove_ai_connection',{p_owner:user.id,p_connection:body.id})
      if(error||data!==true)return respond({error:'Could not remove that connection.'},404)
      return respond({removed:true})
    }
    if(body.action==='save'||body.action==='openrouter-exchange'||body.action==='clone') {
      const c=body.connection as AIConnection
      const provider=c && aiProvider(c.provider)
      if(!provider || typeof c.label!=='string'||!c.label.trim()||c.label.length>80||typeof c.model!=='string'||!c.model.trim()||c.model.length>200||!/^[-\w.:/@]+$/.test(c.model)||typeof c.enabled!=='boolean'||typeof c.supports_images!=='boolean')return respond({error:'Choose a provider, name and valid model ID.'},400)
      if(c.id && !/^[\da-f-]{36}$/i.test(c.id))return respond({error:'Invalid connection.'},400)
      if(!['api_key','oauth','local'].includes(c.auth_method)||c.auth_method==='oauth'&&c.provider!=='openrouter'||(provider.family==='local')!==(c.auth_method==='local'))return respond({error:'Unsupported connection method.'},400)
      // Older clients omit reasoning. A model change cannot carry an effort
      // belonging to the previous model; unchanged legacy edits retain it.
      if(c.id && c.reasoning_effort===undefined) {
        const previous=await db.from('ai_connections').select('model').eq('owner_id',user.id).eq('id',c.id).maybeSingle()
        if(previous.error)return respond({error:'AI connections are temporarily unavailable. Please retry.'},503)
        if(!previous.data)return respond({error:'Connection unavailable.'},404)
        if(previous.data.model!==c.model)c.reasoning_effort=null
      }
      if(c.reasoning_effort!==undefined && c.reasoning_effort!==null) {
        if(provider.id!=='openrouter')return respond({error:'Reasoning options are not published for this connection.'},400)
        const advertised=(await openRouterModels()).find(m=>m.id===c.model)
        if(!advertised||!modelOption(advertised,provider.id).reasoning?.efforts.includes(c.reasoning_effort))return respond({error:'Choose a reasoning level supported by this model.'},400)
      }
      const endpoint=provider.family==='local'?validateLocalEndpoint(c.endpoint||''):null
      let secret=typeof body.apiKey==='string'?body.apiKey.trim():null
      if(body.action==='clone') {
        if(c.id || typeof body.sourceId!=='string' || !/^[\da-f-]{36}$/i.test(body.sourceId))return respond({error:'Invalid source connection.'},400)
        const source=await db.from('ai_connections').select('provider,auth_method').eq('owner_id',user.id).eq('id',body.sourceId).maybeSingle()
        if(!source.data || source.data.provider!==c.provider || source.data.auth_method!==c.auth_method)return respond({error:'Source connection unavailable.'},404)
        if(provider.family!=='local') {
          const credential=await db.rpc('get_ai_connection_secret',{p_owner:user.id,p_connection:body.sourceId})
          if(credential.error || !credential.data)return respond({error:'Source connection unavailable.'},404)
          secret=credential.data
        }
      }
      if(body.action==='openrouter-exchange') {
        if(c.provider!=='openrouter'||c.auth_method!=='oauth'||typeof body.code!=='string'||body.code.length<8||body.code.length>2048||typeof body.verifier!=='string'||!/^[\w-]{43,128}$/.test(body.verifier))return respond({error:'Restart the OpenRouter connection.'},400)
        if(c.id){
          const owned=await db.from('ai_connections').select('id').eq('owner_id',user.id).eq('id',c.id).eq('provider','openrouter').eq('auth_method','oauth').maybeSingle()
          if(owned.error)return respond({error:'AI connections are temporarily unavailable. Please retry.'},503)
          if(!owned.data)return respond({error:'Connection unavailable.'},404)
        }
        const result=await fetch('https://openrouter.ai/api/v1/auth/keys',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:body.code,code_verifier:body.verifier,code_challenge_method:'S256'}),signal:AbortSignal.timeout(12_000),redirect:'error'})
        if(!result.ok)return respond({error:'OpenRouter authorization expired or was declined. Connect again.'},400)
        const exchanged=await result.json();secret=exchanged.key
      }
      if(provider.family!=='local' && secret!==null && (typeof secret!=='string'||secret.length<8||secret.length>4096||/[\r\n]/.test(secret)))return respond({error:'Enter a valid provider credential.'},400)
      const {data,error}=await db.rpc('save_ai_connection',{p_owner:user.id,p_config:{...c,id:c.id||null,label:c.label.trim(),model:c.model.trim(),endpoint},p_secret:secret})
      if(error||!data)return respond({error:'Could not save this AI connection. Check the connection details and try again.'},400)
      return respond({id:data,saved:true})
    }
    return respond({error:'Unsupported action.'},400)
  } catch {return respond({error:'AI connections are temporarily unavailable. Please retry.'},503)}
})
