import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Loader2, Plus, Trash2, ShieldCheck, ChevronRight, SlidersHorizontal, ListOrdered } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Capacitor } from '@capacitor/core'
import { Browser } from '@capacitor/browser'
import AppSelect from './ui/AppSelect'
import FinancialModal from './ui/FinancialModal'
import { cheapestModel, lowestReasoning, modelPrice, type AIModelOption, type ReasoningEffort } from '../../supabase/functions/_shared/aiModelOptions.ts'
import { ADVISER_PERSONAS, adviserPersonaId, DEFAULT_ADVISER_PERSONA } from '../../supabase/functions/_shared/adviserPersonas.ts'
import { AI_CLOUD_FAMILIES, matchesCloudFamily } from '../lib/aiCloudConnections'
import { isOpenRouterReturn } from '../lib/openRouterReturn'
import { AI_PROVIDERS, aiProvider, aiConnectionErrorMessage, createOpenRouterAuthorization, finishOpenRouterAuthorization, manageAI as requestAI, validateLocalEndpoint, verifyAIConnection, verificationMessage, verificationFingerprint, type AIConnection, type VerificationResult } from '../lib/aiConnections'
import '../styles/ai-connections.css'

export default function AIConnectionsPanel({ ownerId }: { ownerId: string | null }) {
  const [connections, setConnections] = useState<AIConnection[]>([])
  const [mode, setMode] = useState('signin')
  const [provider, setProvider] = useState('openrouter')
  const [label, setLabel] = useState(''), [model, setModel] = useState(''), [apiKey, setApiKey] = useState(''), [endpoint, setEndpoint] = useState('http://localhost:11434')
  const [images, setImages] = useState(false), [busy, setBusy] = useState(false), [loading, setLoading] = useState(true), [error, setError] = useState(''), [message, setMessage] = useState('')
  const [editing, setEditing] = useState<AIConnection | null>(null), [adding, setAdding] = useState(false), [removeId, setRemoveId] = useState<string | null>(null)
  const [sourceConnection, setSourceConnection] = useState<AIConnection | null>(null)
  const [models, setModels] = useState<AIModelOption[]>([])
  const [reasoning, setReasoning] = useState<ReasoningEffort | null>(null)
  const [modalOpen, setModalOpen] = useState(false)
  const [cloudFamily,setCloudFamily]=useState<string|null>(null)
  const [persona, setPersona] = useState(DEFAULT_ADVISER_PERSONA), [personaDraft, setPersonaDraft] = useState(DEFAULT_ADVISER_PERSONA)
  const personaDirty = useRef(false), listRequest = useRef(0)
  const [personaOpen,setPersonaOpen]=useState(false),[personaChoice,setPersonaChoice]=useState('balanced'),[customPersona,setCustomPersona]=useState(DEFAULT_ADVISER_PERSONA as string)
  const [orderOpen,setOrderOpen]=useState(false),[orderDraft,setOrderDraft]=useState<string[]>([])
  const [modelsBusy, setModelsBusy] = useState(false)
  const [showProviders, setShowProviders] = useState(false), [moreOptions, setMoreOptions] = useState(false)
  const [testingId, setTestingId] = useState<string | null>(null)
  const [deviceChecks, setDeviceChecks] = useState<Record<string, VerificationResult>>({})
  const testController = useRef<AbortController | null>(null)
  const [headless, setHeadless] = useState(false), [authCode, setAuthCode] = useState('')
  const owner = useRef(ownerId); owner.current = ownerId
  const lastOwner = useRef<string | null>(null)
  const modelRequest = useRef(0)
  const callback = useRef('')
  const location = useLocation(), navigate = useNavigate()
  const manageAI = async (body: Record<string,unknown>, signal?: AbortSignal) => {
    const result = await requestAI(body, signal, ownerId || undefined)
    if (owner.current !== ownerId) throw new Error('Workspace changed')
    return result
  }
  const refresh = async (id = ownerId) => {
    const revision = ++listRequest.current
    const result = await manageAI({ action: 'list' })
    if (owner.current === id && revision === listRequest.current) applyList(result)
  }
  const applyList = (result: {connections?:AIConnection[];persona?:string}) => {
    setConnections(result.connections || [])
    const saved = result.persona || DEFAULT_ADVISER_PERSONA; setPersona(saved)
    if (!personaDirty.current) setPersonaDraft(saved)
  }
  useEffect(() => {
    if (lastOwner.current !== ownerId) {
      lastOwner.current = ownerId
      modelRequest.current++
      listRequest.current++;personaDirty.current=false;setPersona(DEFAULT_ADVISER_PERSONA);setPersonaDraft(DEFAULT_ADVISER_PERSONA);setModalOpen(false);setReasoning(null);setCloudFamily(null);setPersonaOpen(false);setOrderOpen(false)
      testController.current?.abort(); setTestingId(null); setDeviceChecks({}); setShowProviders(false); setMoreOptions(false)
      setConnections([]); setSourceConnection(null); setApiKey(''); setAdding(false); setEditing(null); setHeadless(false); setAuthCode(''); setModels([]); setBusy(false); setModelsBusy(false); setError(''); setMessage(''); callback.current = ''
    }
    if (!ownerId) { setLoading(false); return }
    const controller = new AbortController()
    setLoading(true)
    const revision=++listRequest.current
    void manageAI({ action: 'list' }, controller.signal).then(data => { if (!controller.signal.aborted && owner.current === ownerId && revision===listRequest.current) applyList(data) }).catch(() => { if (!controller.signal.aborted) setError('Could not load AI connections. Retry to connect or reorder models.') }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [ownerId])
  useEffect(() => () => { testController.current?.abort() }, [])
  useEffect(() => {
    if (!ownerId) return
    const params = new URLSearchParams(location.search)
    if (!isOpenRouterReturn(location.pathname, location.search, ownerId)) return
    const code = params.get('code'), state = params.get('state')
    const fingerprint = `${ownerId}:${code}:${state}`
    if (callback.current === fingerprint) return
    callback.current = fingerprint
    // Remove authorization material from history immediately, before exchange.
    params.delete('code'); params.delete('state'); params.delete('ai_oauth')
    params.set('section', 'integrations')
    navigate({ pathname: '/settings', search: params.toString() }, { replace: true })
    if (!code || !state) { setError('OpenRouter sign-in was cancelled or incomplete. Connect again.'); return }
    setBusy(true); setError('')
    void finishOpenRouterAuthorization(ownerId, code, state).then(async () => { if (owner.current !== ownerId) return; await refresh(ownerId); setMessage('OpenRouter credentials saved. Use Verify to check a model response.') }).catch(error => { if (owner.current === ownerId) setError(aiConnectionErrorMessage(error)) }).finally(() => { if (owner.current === ownerId) setBusy(false) })
  }, [ownerId, location.pathname, location.search, navigate])
  const perform = async (action: () => Promise<void>) => {
    if (busy || !ownerId) return
    const id = ownerId; setBusy(true); setError(''); setMessage('')
    try { await action() } catch (error) { if (owner.current === id) { if (error instanceof DOMException && error.name === 'AbortError') setMessage('Verification stopped. No new success is claimed.'); else setError(aiConnectionErrorMessage(error)) } } finally { if (owner.current === id) setBusy(false) }
  }
  const check = async (connection: AIConnection) => {
    if (!ownerId) return
    const id = ownerId, controller = new AbortController(); testController.current = controller; setTestingId(connection.id)
    try {
      const result = await verifyAIConnection(connection, controller.signal, id)
      if (owner.current !== id || controller.signal.aborted) return
      if (result.scope === 'device') setDeviceChecks(previous => ({...previous,[verificationFingerprint(connection)]:result}))
      await refresh(id)
      if (owner.current === id) { if(result.status==='verified')setMessage(verificationMessage(null));else setError(verificationMessage(result.failure)) }
      return result
    } finally { if (testController.current === controller) { testController.current = null; if (owner.current === id) setTestingId(null) } }
  }
  const config = (): Omit<AIConnection, 'priority' | 'id'> => {
    const actual = mode === 'signin' ? 'openrouter' : provider
    return { provider: actual as AIConnection['provider'], label: label.trim() || aiProvider(actual)!.name, model: model.trim(), reasoning_effort:reasoning, auth_method: mode === 'local' ? 'local' : mode === 'signin' ? 'oauth' : 'api_key', endpoint: mode === 'local' ? validateLocalEndpoint(endpoint) : null, supports_images: images, enabled: editing?.enabled ?? true }
  }
  const reorder = (index:number,delta:number) => setOrderDraft(previous=>{const next=[...previous];[next[index],next[index+delta]]=[next[index+delta],next[index]];return next})
  const saveOrder = () => perform(async()=>{await manageAI({action:'reorder',ids:orderDraft});await refresh();setOrderOpen(false);setMessage('Fallback order saved across your account.')})
  const openOrder = () => {setError('');setMessage('');setOrderDraft(connections.map(c=>c.id));setOrderOpen(true)}
  const openPersona = () => {setError('');setMessage('');personaDirty.current=true;setPersonaDraft(persona);setCustomPersona(persona);setPersonaChoice(adviserPersonaId(persona));setPersonaOpen(true)}
  const closePersona = () => {if(busy)return;personaDirty.current=false;setPersonaDraft(persona);setPersonaOpen(false);setError('')}
  const savePersona = () => perform(async()=>{const savingOwner=ownerId;const result=await manageAI({action:'save-persona',persona:personaDraft.trim()});if(owner.current!==savingOwner)return;personaDirty.current=false;setPersona(result.persona);setPersonaDraft(result.persona);setPersonaOpen(false);setMessage('Adviser style saved across your account.')})
  const save = (verify = true) => perform(async () => {
    const savingOwner=ownerId
    const connection = config()
    if (!connection.model || !/^[-\w.:/@]{1,200}$/.test(connection.model)) throw new Error('Enter a valid model ID from your provider or local server.')
    if (mode === 'signin' && !editing && !sourceConnection) {
      const native = Capacitor.isNativePlatform()
      const url = await createOpenRouterAuthorization(ownerId!, connection, native)
      if (native) { await Browser.open({ url }); setHeadless(true); setMessage('Authorize in the browser, then paste its one-time code here.') }
      else window.location.assign(url)
      return
    }
    const saved = await manageAI({ action: sourceConnection ? 'clone' : 'save', sourceId: sourceConnection?.id, connection: { ...connection, id: editing?.id }, ...(apiKey ? { apiKey } : {}) })
    if(owner.current!==savingOwner)return
    setApiKey(''); setSourceConnection(null); setShowProviders(false)
    const result = await manageAI({action:'list'});if(owner.current!==savingOwner)return;applyList(result)
    const stored = (result.connections || []).find((c:AIConnection)=>c.id===saved.id)
    if (verify && stored) { setEditing(stored);setAdding(true);await check(stored) }
    else {setAdding(false);setEditing(null);setModalOpen(false);setMessage('Connection saved. Verify it before relying on this model.')}
  })
  const edit = (c: AIConnection, another = false) => {setCloudFamily(null); modelRequest.current++; setModelsBusy(false); setEditing(another ? null : c); setSourceConnection(another ? c : null); setAdding(true);setModalOpen(true);setError('');setMessage('');setRemoveId(null); setShowProviders(false); setMoreOptions(false); const method=c.auth_method === 'local' ? 'local' : c.auth_method === 'oauth' ? 'signin' : 'api';setMode(method); setProvider(c.provider); setLabel(another ? '' : c.label); setModel(another ? '' : c.model);setReasoning(another?null:c.reasoning_effort||null); setEndpoint(c.endpoint || 'http://localhost:11434'); setImages(c.supports_images); setApiKey(''); setHeadless(false); setModels([]);void loadModels({provider:c.provider,mode:method,endpoint:c.endpoint||'',sourceId:c.id,choose:another}) }
  const reconnect = (c: AIConnection) => {
    if (c.auth_method !== 'oauth') { edit(c); return }
    void perform(async () => {
      const native = Capacitor.isNativePlatform()
      const url = await createOpenRouterAuthorization(ownerId!, {id:c.id,provider:c.provider,label:c.label,model:c.model,reasoning_effort:c.reasoning_effort,auth_method:c.auth_method,endpoint:c.endpoint,supports_images:c.supports_images,enabled:c.enabled}, native)
      if (native) { edit(c); await Browser.open({url}); setHeadless(true); setMessage('Authorize in the browser, then paste its one-time code here.') }
      else window.location.assign(url)
    })
  }
  const changeMode = (value: string) => { modelRequest.current++; setModelsBusy(false); setMode(value); setProvider(value === 'local' ? 'ollama' : 'openrouter'); setApiKey(''); setModel('');setReasoning(null); setLabel(''); setImages(false); setMoreOptions(false); setHeadless(false); setAuthCode(''); setModels([]) }
  const chooseCloudMethod = (family:string,method:'signin'|'api') => {
    changeMode(method);setCloudFamily(family);setEditing(null);setSourceConnection(null);setError('');setMessage('')
    if(method==='api'){setProvider(family);return}
    const source=connections.find(c=>c.provider==='openrouter'&&c.auth_method==='oauth')
    setProvider('openrouter');setLabel(`${AI_CLOUD_FAMILIES[family].name} via OpenRouter`);setSourceConnection(source||null)
    void loadModels({provider:'openrouter',mode:'signin',endpoint:'',sourceId:source?.id,choose:true,family})
  }
  const chooseProvider = (p: typeof AI_PROVIDERS[number]) => {
    setEditing(null);setSourceConnection(null);setAdding(true);setModalOpen(true);setShowProviders(false);setCloudFamily(null)
    if(AI_CLOUD_FAMILIES[p.id]){chooseCloudMethod(p.id,'signin');return}
    const method=p.family==='local'?'local':p.id==='openrouter'?'signin':'api';changeMode(method);setProvider(p.id)
    const address=p.id==='local'?'http://localhost:1234/v1':'http://localhost:11434';setEndpoint(address);setError('');setMessage('')
    if(p.id==='openrouter')void loadModels({provider:p.id,mode:method,endpoint:address,choose:true,family:null})
  }
  const selectModel = (selected:AIModelOption) => {setModel(selected.id);setReasoning(lowestReasoning(selected));setImages(selected.images===true)}
  const loadModels = async (override?:{provider:string;mode:string;endpoint:string;sourceId?:string;choose:boolean;family?:string|null}) => {
    if ((!override && modelsBusy) || !ownerId) return
    const id = ownerId, request = ++modelRequest.current; setModelsBusy(true); setError('')
    const selectedProvider=override?.provider||provider,method=override?.mode||mode,address=override?.endpoint??endpoint
    try {
      let result
      if (method === 'local') {
        const base = validateLocalEndpoint(address)
        const response = await fetch(`${base}/${selectedProvider === 'ollama' ? 'api/tags' : 'models'}`, { credentials:'omit', redirect:'error', signal:AbortSignal.timeout(10_000) })
        if (!response.ok) throw new Error('Could not reach your model server.')
        const data = await response.json(); result = {models:(data.models || data.data || []).map((m:any) => ({id:m.id||m.name,label:m.id||m.name,images:null,inputPrice:null,outputPrice:null,reasoning:null}))}
      } else result = await manageAI({action:'models',provider:selectedProvider,apiKey:override?'':apiKey,id:override?.sourceId || editing?.id || sourceConnection?.id})
      if (owner.current === id && modelRequest.current === request) {
        const family=override ? override.family : cloudFamily
        const available=(result.models||[]).filter((m:AIModelOption)=>selectedProvider!=='openrouter'||matchesCloudFamily(m.id,family));setModels(available)
        if(override ? override.choose : !editing && !sourceConnection && !model){const cheapest=cheapestModel(available);if(cheapest)selectModel(cheapest);else if(available.length===1)selectModel(available[0])}
        if (!available.length) { setMoreOptions(true); setMessage('No models returned for this selection. Refresh the catalogue or enter a model ID under More options.') }
      }
    } catch (error) { if (owner.current === id && modelRequest.current === request) setError(aiConnectionErrorMessage(error)) }
    finally { if (owner.current === id && modelRequest.current === request) setModelsBusy(false) }
  }
  const primaryId = connections.find(c => c.enabled)?.id
  const selectedModel = models.find(m=>m.id===model)
  const activeConnection = editing ? connections.find(c=>c.id===editing.id) || editing : null
  const currentStatus = (c:AIConnection) => c.auth_method==='local' ? deviceChecks[verificationFingerprint(c)]?.status || 'untested' : c.verification_status || 'untested'
  const statusText = (c:AIConnection) => testingId===c.id?'Checking response...':currentStatus(c)==='verified'?'Text response verified':currentStatus(c)==='failed'?'Needs attention':currentStatus(c)==='unknown'?'Status unknown':'Not verified'
  const closeModal = () => {if(busy)return;modelRequest.current++;setModelsBusy(false);setModalOpen(false);setAdding(false);setEditing(null);setSourceConnection(null);setApiKey('');setAuthCode('');setHeadless(false);setError('');setMessage('');setRemoveId(null)}
  const openAdd = () => {setCloudFamily(null);setModalOpen(true);setShowProviders(true);setAdding(false);setEditing(null);setSourceConnection(null);setApiKey('');setError('');setMessage('');setModels([]);setMoreOptions(false)}
  const chooseValue = (id:string) => {const option=models.find(m=>m.id===id);if(option)selectModel(option);else{setModel(id);setReasoning(null)}}
  const draftChanged = Boolean(editing && (model!==editing.model || reasoning!==(editing.reasoning_effort||null) || label.trim()!==editing.label || apiKey || images!==editing.supports_images || mode==='local'&&endpoint!==editing.endpoint))
  const savedPersonaName=ADVISER_PERSONAS.find(p=>p.id===adviserPersonaId(persona))?.name || 'Custom'
  const orderedConnections=orderDraft.map(id=>connections.find(c=>c.id===id)).filter((c):c is AIConnection=>Boolean(c))
  const anyDialog=modalOpen||personaOpen||orderOpen
  return <section id="settings-ai-connections" className="ai-connections" aria-label="AI connections">
    <div className="ai-heading"><div><h3>AI assistants <span className="ai-count">{connections.length}</span></h3><p>Your connections for financial advice.</p></div><button type="button" className="ai-primary" disabled={busy||loading||!ownerId} onClick={openAdd}><Plus size={15}/>Add AI</button></div><div className="ai-control-strip"><button type="button" className="ai-preference-trigger" disabled={busy||loading||!ownerId} onClick={openPersona} aria-label="Choose adviser persona"><SlidersHorizontal size={16}/><span>Adviser style <strong>{savedPersonaName}</strong></span><ChevronRight size={14}/></button><button type="button" className="ai-preference-trigger" disabled={busy||loading||!ownerId} onClick={openOrder} aria-label="Manage fallback order"><ListOrdered size={16}/><span>Fallback order <strong>{connections.find(c=>c.enabled)?.label || 'Not set'}</strong></span><ChevronRight size={14}/></button></div>
    {loading&&<p role="status" className="ai-muted"><Loader2 size={15} className="animate-spin"/>Loading connections...</p>}
    {!anyDialog&&error&&<p role="alert" className="ai-error">{error}</p>}
    {!anyDialog&&message&&<p role="status" className="ai-success">{message}</p>}
    <div className="ai-cards" aria-label="Integrated AIs">{[...connections].sort((a,b)=>a.label.localeCompare(b.label)||a.id.localeCompare(b.id)).map(c=><button key={c.id} type="button" className="ai-small-card" aria-label={`Open ${c.label} connection`} disabled={busy} onClick={()=>edit(c)}>
      <span className="ai-card-top"><span className="ai-provider-mark" aria-hidden="true">{aiProvider(c.provider)?.name.slice(0,2).toUpperCase()}</span>{primaryId===c.id&&<span className="ai-chip">Primary</span>}{!c.enabled&&<span className="ai-chip">Paused</span>}</span><strong>{c.label}</strong><span className="ai-card-model">{c.model}</span><span className={`ai-status ai-status-${currentStatus(c)}`}><ShieldCheck size={12}/>{statusText(c)}</span>
    </button>)}</div>
    {!loading&&!connections.length&&<div className="ai-empty"><ShieldCheck size={22}/><strong>No AIs connected yet</strong><p>Add an AI to start financial advice.</p><button type="button" disabled={!ownerId} onClick={openAdd}>Connect your first AI</button></div>}
    {orderOpen&&<FinancialModal title="Fallback order" eyebrow="AI PREFERENCES" onClose={()=>{if(!busy){setOrderOpen(false);setError('')}}} closeLabel="Close fallback order" busy={busy} className="ai-connection-modal ai-order-modal">
      <div className="fm-body ai-dialog-body">{error&&<p role="alert" className="ai-error">{error}</p>}<p className="ai-muted">The first enabled AI starts. If it fails, the next tries. Paused AIs are skipped.</p><ol className="ai-order-list" aria-label="AI priority order">{orderedConnections.map((c,index)=><li key={c.id}><span className="ai-rank">{index+1}</span><div><strong>{c.label}</strong><small>{c.enabled?'Enabled':'Paused - skipped'}{c.enabled&&orderedConnections.find(x=>x.enabled)?.id===c.id?' / Primary':''}</small></div><button type="button" disabled={busy||index===0} aria-label={`Move ${c.label} up`} onClick={()=>reorder(index,-1)}><ArrowUp size={14}/></button><button type="button" disabled={busy||index===orderedConnections.length-1} aria-label={`Move ${c.label} down`} onClick={()=>reorder(index,1)}><ArrowDown size={14}/></button></li>)}</ol>{!connections.length&&<p className="ai-muted">Add an AI first, then choose which one starts.</p>}</div><footer className="fm-footer ai-dialog-footer"><button type="button" disabled={busy} onClick={()=>{setOrderOpen(false);setError('')}}>Cancel</button><button type="button" className="ai-primary" disabled={busy||orderDraft.join('|')===connections.map(c=>c.id).join('|')} onClick={()=>void saveOrder()}>{busy?'Saving...':'Save order'}</button></footer>
    </FinancialModal>}
    {personaOpen&&<FinancialModal title="Adviser style" eyebrow="AI PREFERENCES" onClose={closePersona} closeLabel="Close adviser style" busy={busy} className="ai-connection-modal ai-persona-modal" motionKey={personaChoice}>
      <div className="fm-body ai-dialog-body">{error&&<p role="alert" className="ai-error">{error}</p>}<p className="ai-muted">Choose a starting style, or write your own.</p><div className="ai-persona-presets" role="radiogroup" aria-label="Adviser persona presets">{ADVISER_PERSONAS.map(p=><label key={p.id} className={`ai-persona-choice ${personaChoice===p.id?'is-selected':''}`}><input type="radio" name="ai-persona" aria-label={p.name} checked={personaChoice===p.id} disabled={busy} onChange={()=>{setPersonaChoice(p.id);setPersonaDraft(p.prompt)}}/><span><strong>{p.name}</strong><small>{p.summary}</small></span></label>)}<label className={`ai-persona-choice ${personaChoice==='custom'?'is-selected':''}`}><input type="radio" name="ai-persona" aria-label="Custom" checked={personaChoice==='custom'} disabled={busy} onChange={()=>{setPersonaChoice('custom');setPersonaDraft(customPersona)}}/><span><strong>Custom</strong><small>Your language, tone and approach.</small></span></label></div>
      {personaChoice==='custom'?<label className="ai-persona-editor">Your instructions<textarea aria-label="Adviser persona" rows={5} maxLength={2000} value={personaDraft} disabled={busy} onChange={e=>{setPersonaDraft(e.target.value);setCustomPersona(e.target.value)}}/><small>{personaDraft.length}/2000</small></label>:<div className="ai-persona-preview"><p>{personaDraft}</p><button type="button" disabled={busy} onClick={()=>{setCustomPersona(personaDraft);setPersonaChoice('custom')}}>Customize this style</button></div>}
      <p className="ai-persona-principle"><ShieldCheck size={14}/>Every style stays candid about risks and uncertainty. AI can still make mistakes.</p><details className="ai-accuracy"><summary>Accuracy rules always apply</summary><p>Personas change how advice is explained. They cannot override the accuracy rules, hide risks or make the adviser agree just to please you. Auditor is a review style, not a professional audit.</p></details></div><footer className="fm-footer ai-dialog-footer"><button type="button" disabled={busy} onClick={closePersona}>Cancel</button><button type="button" className="ai-primary" disabled={busy||!personaDraft.trim()||personaDraft.trim()===persona} onClick={()=>void savePersona()}>{busy?'Saving...':'Save persona'}</button></footer>
    </FinancialModal>}
    {modalOpen&&<FinancialModal title={showProviders?'Add AI':editing?editing.label:sourceConnection?'Add another model':`Connect ${cloudFamily?AI_CLOUD_FAMILIES[cloudFamily].name:aiProvider(provider)?.name}`} eyebrow="AI CONNECTION" onClose={closeModal} closeLabel="Close AI connection" busy={busy} className="ai-connection-modal" motionKey={showProviders?'providers':provider}>
      <div className="fm-body ai-dialog-body">
        {error&&<p role="alert" className="ai-error">{error}</p>}{message&&<p role="status" className="ai-success">{message}</p>}
        {showProviders?<><p className="ai-muted">Choose how you want to connect.</p><div className="ai-provider-gallery" aria-label="Supported AI integrations">{AI_PROVIDERS.filter(p=>p.family!=='local').map(p=><button type="button" key={p.id} onClick={()=>chooseProvider(p)}><strong>{p.name}</strong><span>{p.id==='openrouter'?'Account sign-in':AI_CLOUD_FAMILIES[p.id]?'Cloud sign-in or API key':'API key'}</span></button>)}</div><details className="ai-accuracy"><summary>About account sign-in</summary><p>OpenRouter sign-in works independently in the cloud and can connect GPT, Claude, Gemini and Grok models. It uses OpenRouter access and credits, not those providers' consumer subscriptions. Direct provider account connections need provider-supported authorization for RR.</p></details></>:
        adding&&<>
          {cloudFamily&&!editing&&<div className="ai-cloud-route"><label>Connect using<AppSelect aria-label="AI connection method" value={mode==='signin'?'signin':'api'} disabled={busy} onChange={e=>chooseCloudMethod(cloudFamily,e.target.value as 'signin'|'api')}><option value="signin">OpenRouter account (cloud sign-in)</option><option value="api">{AI_CLOUD_FAMILIES[cloudFamily].name} provider API key</option></AppSelect></label><p className="ai-muted">{mode==='signin'?`Access ${AI_CLOUD_FAMILIES[cloudFamily].name} models through OpenRouter. Uses its model pricing and your OpenRouter credits, not your ${AI_CLOUD_FAMILIES[cloudFamily].name} subscription.`:'Your provider API account uses its own billing.'}</p><details className="ai-accuracy"><summary>About direct provider sign-in</summary><p>{AI_CLOUD_FAMILIES[cloudFamily].direct}</p></details></div>}
          {activeConnection&&<div className="ai-connection-summary"><span className={`ai-status ai-status-${currentStatus(activeConnection)}`}><ShieldCheck size={15}/>{statusText(activeConnection)}</span><span>{activeConnection.auth_method==='oauth'?'OpenRouter account':activeConnection.auth_method==='local'?'Local model server':'Encrypted API key'}</span>{activeConnection.verification_checked_at&&<small>Last check {new Date(activeConnection.verification_checked_at).toLocaleString()}</small>}{activeConnection.verification_failure&&<p>{verificationMessage(activeConnection.verification_failure)}</p>}{draftChanged&&<p className="ai-muted">Changed settings need to be saved and verified.</p>}</div>}
          {mode==='signin'&&!editing&&!sourceConnection&&!cloudFamily&&<p className="ai-muted">Sign in with OpenRouter. Free models are preferred by default; paid models use your OpenRouter credits.</p>}
          {sourceConnection&&<p className="ai-muted">Reuses {sourceConnection.label}'s credential. No new sign-in or key needed.</p>}
          <div className="ai-dialog-grid">
            {mode==='api'&&!sourceConnection&&<label className="ai-full">{editing?'Replace API key (optional)':'API key'}<input aria-label="AI API key" type="password" maxLength={4096} autoComplete="new-password" value={apiKey} onChange={e=>setApiKey(e.target.value)}/></label>}
            {mode==='local'&&<label className="ai-full">Server URL<input aria-label="Local AI server URL" type="url" value={endpoint} onChange={e=>setEndpoint(e.target.value)}/></label>}
            <label className="ai-full">Model<AppSelect aria-label="Available AI models" value={model} disabled={modelsBusy||busy} onChange={e=>chooseValue(e.target.value)}><option value="">{modelsBusy?'Loading available models...':'Choose a model'}</option>{model&&!models.some(m=>m.id===model)&&<option value={model}>{model}</option>}{models.map(m=><option value={m.id} key={m.id}>{m.label}{m.inputPrice===0&&m.outputPrice===0?' - Free':''}</option>)}</AppSelect><small>{selectedModel?modelPrice(selectedModel):modelsBusy?'Checking your model catalogue...':model?'Pricing not published for this selection.':'Free models are preferred where prices are available.'}</small></label>
            <label>Reasoning<AppSelect aria-label="AI reasoning level" value={reasoning||''} disabled={!selectedModel?.reasoning||busy} onChange={e=>setReasoning((e.target.value||null) as ReasoningEffort|null)}><option value="">{selectedModel?.reasoning?'Provider default':'Not adjustable for this model'}</option>{selectedModel?.reasoning?.efforts.map(e=><option key={e} value={e}>{e==='none'?'Off (lowest)':e==='minimal'?'Minimal':e==='xhigh'?'Extra high':e[0].toUpperCase()+e.slice(1)}</option>)}</AppSelect><small>Only published model options are offered.</small></label>
            <div className="ai-model-actions"><button type="button" disabled={busy||modelsBusy||mode==='api'&&!editing&&!sourceConnection&&!apiKey.trim()} onClick={()=>void loadModels()}>{modelsBusy?'Loading...':'Refresh available models'}</button><button type="button" disabled={busy||!cheapestModel(models)} onClick={()=>{const lowest=cheapestModel(models);if(lowest)selectModel(lowest)}}>Use lowest-cost defaults</button></div>
          </div>
          {activeConnection&&<label className="ai-toggle"><input type="checkbox" checked={activeConnection.enabled} disabled={busy} onChange={e=>{const enabled=e.target.checked;void perform(async()=>{const savingOwner=ownerId;setEditing({...activeConnection,enabled});setConnections(previous=>previous.map(c=>c.id===activeConnection.id?{...c,enabled}:c));try{await manageAI({action:'save',connection:{...activeConnection,enabled}});await refresh(savingOwner)}catch(error){if(owner.current===savingOwner){setEditing(activeConnection);setConnections(previous=>previous.map(c=>c.id===activeConnection.id?activeConnection:c))}throw error}})}}/>Use this AI in the fallback order</label>}
          <details open={moreOptions} className="ai-more-options" onToggle={e=>setMoreOptions(e.currentTarget.open)}><summary>More options</summary><div className="ai-dialog-grid"><label>Connection name (optional)<input aria-label="AI connection name" maxLength={80} value={label} placeholder={aiProvider(provider)?.name} onChange={e=>setLabel(e.target.value)}/></label><label>Model ID (manual)<input aria-label="AI model ID" maxLength={200} value={model} onChange={e=>{setModel(e.target.value);setReasoning(null)}}/></label></div><label className="ai-toggle"><input type="checkbox" checked={images} onChange={e=>setImages(e.target.checked)}/>Receipt image support</label><p className="ai-muted">A text check does not verify images or web research.</p>{provider==='openrouter'&&!editing&&!sourceConnection&&!cloudFamily&&<button type="button" onClick={()=>{setMode(mode==='signin'?'api':'signin');setApiKey('')}}>{mode==='signin'?'Use an OpenRouter API key instead':'Use OpenRouter account sign-in'}</button>}</details>
          {activeConnection&&<div className="ai-detail-actions"><button type="button" disabled={busy} onClick={()=>reconnect(activeConnection)}>Reconnect</button><button type="button" disabled={busy} onClick={()=>edit(activeConnection,true)}>Add another model</button><button type="button" disabled={busy} onClick={()=>setRemoveId(activeConnection.id)}><Trash2 size={13}/>Remove</button></div>}
          {removeId&&<div className="ai-remove-confirm"><p>Remove this AI connection? Other connections remain.</p><button type="button" disabled={busy} onClick={()=>void perform(async()=>{await manageAI({action:'delete',id:removeId});setModalOpen(false);setRemoveId(null);await refresh()})}>Remove connection</button><button type="button" onClick={()=>setRemoveId(null)}>Keep it</button></div>}
          {mode==='local'&&<p className="ai-muted">Your server must be reachable from this device and allow this app's origin. On a phone, localhost means the phone itself.</p>}
          {headless&&<label>One-time authorization code<input aria-label="OpenRouter authorization code" autoComplete="off" value={authCode} onChange={e=>setAuthCode(e.target.value)}/><button type="button" disabled={busy||!authCode.trim()} onClick={()=>void perform(async()=>{await finishOpenRouterAuthorization(ownerId!,authCode.trim(),undefined,true);setAuthCode('');setHeadless(false);setModalOpen(false);await refresh();setMessage('Credentials saved. Open the card to verify.')})}>Finish connection</button></label>}
          <p className="ai-test-note">Verification sends a short test only, without financial details. Paid models may use credits.</p>
        </>}
      </div>
      <footer className="fm-footer ai-dialog-footer"><button type="button" disabled={busy} onClick={closeModal}>Cancel</button>{testingId?<button type="button" onClick={()=>testController.current?.abort()}>Stop test</button>:!showProviders&&adding&&<>{!(mode==='signin'&&!editing&&!sourceConnection)&&<button type="button" disabled={busy||modelsBusy||!model.trim()||headless||mode==='api'&&!editing&&!sourceConnection&&!apiKey.trim()} onClick={()=>void save(false)}>Save without testing</button>}<button type="button" className="ai-primary" disabled={busy||modelsBusy||!model.trim()||headless||mode==='api'&&!editing&&!sourceConnection&&!apiKey.trim()} onClick={()=>{if(activeConnection&&!draftChanged)void perform(()=>check(activeConnection).then(()=>{}));else void save(true)}}>{busy?'Working...':mode==='signin'&&!editing&&!sourceConnection?'Continue with OpenRouter':activeConnection&&!draftChanged?'Verify':'Verify and finish'}</button></>}</footer>
    </FinancialModal>}
  </section>
}
