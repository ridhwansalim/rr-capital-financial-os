import assert from 'node:assert/strict'
import {AI_PROVIDERS,providerRequest,providerText,parseReceiptResult,validateLocalEndpoint,runAIPriority} from '../functions/_shared/aiProviders.ts'
import {connectionTestRequest,hasVerificationText,verificationFailure,verificationFingerprint} from '../functions/_shared/aiVerification.ts'
const connection=(id,priority,overrides={})=>({id,priority,label:id,provider:'openai',model:'example-model',auth_method:'api_key',endpoint:null,enabled:true,supports_images:true,...overrides})
const image={mimeType:'image/png',imageBase64:'aGVsbG8='}
for(const p of AI_PROVIDERS){
 const c=connection(p.id,0,{provider:p.id,auth_method:p.family==='local'?'local':'api_key',endpoint:p.family==='local'?'http://localhost:11434':null})
 const r=providerRequest(c,'test-secret',image)
 assert.ok(r.url.startsWith(p.family==='local'?'http://localhost:11434':p.base))
 assert.ok(!r.url.includes('test-secret'))
 assert.ok(!JSON.stringify(r.body).includes('test-secret'))
 assert.ok(JSON.stringify(r.body).includes(image.imageBase64))
}
assert.equal(validateLocalEndpoint('http://127.0.0.1:11434/'),'http://127.0.0.1:11434')
assert.equal(validateLocalEndpoint('https://models.example.com/v1/'),'https://models.example.com/v1')
for(const url of ['http://192.168.1.2:11434','https://user:password@models.example.com','file:///etc/passwd','http://169.254.169.254','https://host/?token=secret'])assert.throws(()=>validateLocalEndpoint(url))
assert.deepEqual(parseReceiptResult('```json\n{"amount":25.249,"description":"Store","type":"expense"}\n```'),{amount:25.25,description:'Store',type:'expense'})
for(const value of ['not json','{"amount":0,"description":"No total","type":"expense"}',{amount:5,description:'',type:'income'},{amount:Infinity,description:'Store',type:'expense'}])assert.throws(()=>parseReceiptResult(value))
assert.equal(providerText('anthropic',{content:[{type:'thinking',text:'private reasoning'},{type:'text',text:'result'}]}),'result')
assert.throws(()=>providerText('openrouter',{error:{message:'secret provider diagnostic'}}))
for(const p of AI_PROVIDERS){
 const c=connection(p.id,0,{provider:p.id,auth_method:p.family==='local'?'local':'api_key',endpoint:p.family==='local'?'http://localhost:11434':null})
 const request=connectionTestRequest(c,'fixture-credential')
 assert.ok(JSON.stringify(request.body).includes('Reply with the word connected.'))
 assert.ok(!JSON.stringify(request.body).includes('fixture-credential'))
 assert.ok(!JSON.stringify(request.body).includes('imageBase64'))
 if(p.id==='gemini')assert.equal(request.body.generationConfig.responseMimeType,undefined)
}
assert.equal(hasVerificationText('openai',{output:[{content:[{type:'output_text',text:'connected'}]}]}),true)
assert.equal(hasVerificationText('anthropic',{content:[{type:'thinking',text:'hidden'}]}),false)
assert.equal(hasVerificationText('openrouter',{error:{message:'private key'}}),false)
assert.equal(hasVerificationText('gemini',{candidates:[]}),false)
assert.equal(hasVerificationText('gemini',{candidates:[{content:{parts:[{thought:true,text:'Thinking'}]}}]}),false)
assert.equal(hasVerificationText('openai',{status:'incomplete',output:[{content:[{type:'output_text',text:'Partial'}]}]}),false)
assert.equal(verificationFailure(401),'access');assert.equal(verificationFailure(402),'billing');assert.equal(verificationFailure(429),'rate_limit');assert.equal(verificationFailure(503),'unavailable')
assert.notEqual(verificationFingerprint(connection('one',0)),verificationFingerprint(connection('one',0,{model:'other'})))
assert.notEqual(verificationFingerprint(connection('one',0,{verification_revision:'a'})),verificationFingerprint(connection('one',0,{verification_revision:'b'})))
const calls=[],events=[]
const result=await runAIPriority([connection('gemini',2),connection('claude',0),connection('gpt',1)],async c=>{calls.push(c.id);if(c.id==='claude')throw new Error('HTTP 429');return 'done'}, {onAttempt:e=>events.push(e)})
assert.deepEqual(calls,['claude','gpt']);assert.equal(result.connection.id,'gpt')
assert.deepEqual(events.map(e=>e.status),['trying','failed','trying','succeeded'])
const skipped=[]
await runAIPriority([connection('paused',0,{enabled:false}),connection('text-only',1,{supports_images:false}),connection('vision',2)],async c=>{skipped.push(c.id);return true},{images:true})
assert.deepEqual(skipped,['vision'])
const timed=[]
await runAIPriority([connection('hang',0),connection('fast',1)],async c=>{timed.push(c.id);if(c.id==='hang')return new Promise(()=>{});return 'ok'},{timeoutMs:10})
assert.deepEqual(timed,['hang','fast'])
const controller=new AbortController(),abortedCalls=[]
const waiting=runAIPriority([connection('hang',0),connection('never',1)],async c=>{abortedCalls.push(c.id);return new Promise(()=>{})},{signal:controller.signal,timeoutMs:10000})
controller.abort();await assert.rejects(waiting);assert.deepEqual(abortedCalls,['hang'])
let quotaCalls=0
await assert.rejects(runAIPriority([connection('a',0),connection('b',1)],async()=>{quotaCalls++;throw Object.assign(new Error('Quota'),{code:'stop_routing'})}));assert.equal(quotaCalls,1)
await assert.rejects(runAIPriority([connection('off',0,{enabled:false})],async()=>true))
console.log('AI routing: provider formats, ordered failover, vision/paused filtering, timeout, cancellation and quota stops passed.')
