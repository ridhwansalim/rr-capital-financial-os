import AppSelect from '../components/ui/AppSelect'
import DateInput from '../components/ui/DateInput'
import DebtAdjustmentModal from '../components/DebtAdjustmentModal'
import DebtAdjustmentApprovals from '../components/DebtAdjustmentApprovals'
import {activeDebt,canSettleDebt,debtTotals,owedToViewer,type PersonObligation} from '../lib/personDebts'
import { loadTransactionReferences } from '../lib/transactionReferenceData'
import type { ReactNode } from 'react'
import AnimatedNumber from '../components/motion/AnimatedNumber'
import { useCallback, useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ArrowDownLeft, ArrowUpRight, CalendarClock, Loader2, ReceiptText, UserRound, Wallet } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { usePageOwnerId, usePageSnapshot } from '../lib/pageData'
import PageHeader from '../components/PageHeader'
import { formatIndiaDate,toIndiaDateInputValue } from '../lib/financeDate'
import SettleDebtModal from '../components/SettleDebtModal'

type Obligation = PersonObligation
type Interaction = { id: string; title: string; detail: string; amount: number; date: string; kind: string; status?:string; direction: number; obligation?: Obligation; canSettle?: boolean }
const money = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`

export default function Customer360() {
  const { id = '' } = useParams()
  const [params] = useSearchParams()
  const kind = params.get('kind') === 'profile' ? 'profile' : 'contact'
  const viewerId = usePageOwnerId() || ''
  const [settlingObligation, setSettlingObligation] = useState<Obligation | null>(null)
  const [settlementNotice, setSettlementNotice] = useState('')
  const [adjustOpen,setAdjustOpen]=useState(false)
  const [historyQuery,setHistoryQuery]=useState('')
  const [historyType,setHistoryType]=useState('all')
  const [historyDirection,setHistoryDirection]=useState('all')
  const [historyStatus,setHistoryStatus]=useState('all')
  const [from,setFrom]=useState(''),[to,setTo]=useState('')
  const readCustomer = useCallback(async (signal: AbortSignal) => {
    const [contact, profile, obligationResult, transactionResult, emiResult] = await Promise.all([
      kind === 'contact' ? supabase.from('contacts').select('name').eq('id', id).abortSignal(signal).maybeSingle() : Promise.resolve({data:null,error:null}),
      kind === 'profile' ? supabase.rpc('profile_labels', {p_profile_ids:[id]}).abortSignal(signal) : Promise.resolve({data:null,error:null}),
      supabase.from('obligations').select('id,owner_id,type,amount,total_amount,description,reason,status,is_emi,created_at,creditor_profile_id,debtor_profile_id,contact_id,shadow_contact_id').or(kind === 'profile' ? `creditor_profile_id.eq.${id},debtor_profile_id.eq.${id},profile_id.eq.${id}` : `contact_id.eq.${id},shadow_contact_id.eq.${id}`).order('created_at', {ascending:false}).order('id').limit(200).abortSignal(signal),
      (async () => {
        const references = await loadTransactionReferences(signal)
        const ids = [...new Set(references.filter(row => (kind === 'profile' ? row.profile_id : row.contact_id) === id).map(row => row.transaction_id))]
        let query = supabase.from('transactions').select('id,amount,description,created_at,contact_id,tagged_profile_id,from_account_id,to_account_id')
        const field = kind === 'profile' ? 'tagged_profile_id' : 'contact_id'
        query = ids.length && /^[0-9a-f-]{36}$/i.test(id) ? query.or(`${field}.eq.${id},id.in.(${ids.join(',')})`) : query.eq(field, id)
        const result = await query.order('created_at', {ascending:false}).limit(200).abortSignal(signal)
        return {...result, referenceName: references.find(row => (kind === 'profile' ? row.profile_id : row.contact_id) === id)?.name}
      })(),
      supabase.from('recurring_emis').select('*').or(kind === 'profile' ? `counterparty_profile_id.eq.${id}` : `shadow_contact_id.eq.${id}`).order('created_at', {ascending:false}).limit(50).abortSignal(signal),
    ])
    for(const result of [contact,profile,obligationResult,transactionResult,emiResult]) if(result.error) throw result.error
    const profileRow = Array.isArray(profile.data) ? profile.data[0] as {full_name?:string|null;username?:string|null}|undefined : undefined
    const name = contact.data?.name || (profileRow ? profileRow.full_name || profileRow.username : null) || transactionResult.referenceName || 'Person'
    const obligations = (obligationResult.data || []) as Obligation[]
    if(obligations.length===200){
      for(let page=200;;page+=200){
        const next=await supabase.from('obligations').select('id,owner_id,type,amount,total_amount,description,reason,status,is_emi,created_at,creditor_profile_id,debtor_profile_id,contact_id,shadow_contact_id').or(kind==='profile'?`creditor_profile_id.eq.${id},debtor_profile_id.eq.${id},profile_id.eq.${id}`:`contact_id.eq.${id},shadow_contact_id.eq.${id}`).order('created_at',{ascending:false}).order('id').range(page,page+199).abortSignal(signal)
        if(next.error)throw next.error;obligations.push(...(next.data||[]) as Obligation[]);if(!next.data||next.data.length<200)break
      }
    }
    const ids = obligations.map(row=>row.id)
    const settlementResult = ids.length ? await supabase.from('settlements').select('*').in('obligation_id',ids).order('created_at',{ascending:false}).limit(100).abortSignal(signal) : {data:[],error:null}
    if(settlementResult.error) throw settlementResult.error
    const adjustments=await supabase.from('debt_adjustments').select('*').or(kind==='contact'?`contact_id.eq.${id}`:`initiator_id.eq.${id},counterparty_profile_id.eq.${id}`).order('created_at',{ascending:false}).limit(100).abortSignal(signal)
    if(adjustments.error)throw adjustments.error
    return {adjustments:adjustments.data||[],name,obligations,transactions:(transactionResult.data || []) as Array<Record<string,unknown>>,emis:(emiResult.data || []) as Array<Record<string,unknown>>,settlements:(settlementResult.data || []) as Array<Record<string,unknown>>}
  },[id,kind])
  const snapshot=usePageSnapshot(`customer:${kind}:${id}`,readCustomer)
  const busy=snapshot.isLoading,name=snapshot.data?.name || 'Person',obligations=snapshot.data?.obligations || [],transactions=snapshot.data?.transactions || [],emis=snapshot.data?.emis || [],settlements=snapshot.data?.settlements || []

  const active = obligations.filter(activeDebt)
  const cents=debtTotals(obligations,viewerId),lent=cents.lent/100,borrowed=cents.borrowed/100
  const payableObligations=obligations.filter(row=>canSettleDebt(row,viewerId))
  const openSettleUp = () => {
    const obligation = payableObligations[0]
    if (!obligation) {
      setSettlementNotice('There are no eligible outstanding debts to settle with this person.')
      return
    }
    setSettlementNotice('')
    setSettlingObligation({ ...obligation, description: obligation.description || obligation.reason || `Payment to ${name}` })
  }
  const interactions = useMemo<Interaction[]>(() => [
    ...obligations.map(row => ({ id: `ob-${row.id}`, title: row.description || row.reason || (row.is_emi ? 'Installment' : 'Debt / IOU'), detail: `${owedToViewer(row,viewerId)?'Lent':'Borrowed'} · ${row.status}${row.is_emi ? ' · EMI' : ''}`, amount: Number(row.amount), date: row.created_at, kind: 'Obligation', status:row.status,direction: owedToViewer(row,viewerId) ? 1 : -1, obligation: row, canSettle: canSettleDebt(row,viewerId) })),
    ...transactions.map((row, index) => ({ id: `tx-${String(row.id || index)}`, title: String(row.description || 'Transaction'), detail: 'Ledger transaction', amount: Number(row.amount || 0), date: String(row.created_at || ''), kind: 'Transaction', direction: row.from_account_id ? -1 : 1 })),
    ...settlements.map((row, index) => ({ id: `st-${String(row.id || index)}`, title: 'Settlement', detail: String(row.status || 'Payment'), amount: Number(row.amount || 0), date: String(row.created_at || ''), kind: 'Settlement',status:String(row.status||''), direction: 0 })),
    ...emis.map((row, index) => ({ id: `emi-${String(row.id || index)}`, title: String(row.name || 'Recurring EMI'), detail: `EMI · ${String(row.status || '')}`, amount: Number(row.amount || 0), date: String(row.created_at || ''), kind: 'EMI',status:String(row.status||''), direction: 0 })),
    ...(snapshot.data?.adjustments||[]).map(row=>({id:`adjust-${row.id}`,title:'Balance adjustment',detail:`${row.status} \u00b7 No cash transferred`,amount:Number(row.offset_amount),date:String(row.created_at),kind:'Adjustment',status:String(row.status),direction:0})),
  ].sort((a, b) => b.date.localeCompare(a.date)), [obligations, transactions, settlements, emis, viewerId,snapshot.data?.adjustments])

  const filteredInteractions=interactions.filter(item=>{
    const day=item.date?toIndiaDateInputValue(new Date(item.date)):''
    return `${item.title} ${item.detail}`.toLocaleLowerCase().includes(historyQuery.trim().toLocaleLowerCase()) &&
      (historyType==='all'||item.kind===historyType) && (historyStatus==='all'||item.status===historyStatus) &&
      (historyDirection==='all'||(historyDirection==='lent'?item.direction>0:item.direction<0)) && (!from||day>=from)&&(!to||day<=to)
  })

  return <div className="page-shell mx-auto w-full max-w-5xl space-y-5 pb-24">
    <PageHeader title={name} description="People 360 - Shared balances and financial history" icon={<UserRound className="text-[var(--brand-primary)]" />} action={<div className="flex flex-wrap gap-2"><button type="button" disabled={lent<=0||borrowed<=0} onClick={()=>setAdjustOpen(true)} className="rounded-xl border border-[var(--line)] bg-[var(--surface-soft)] px-4 py-2.5 text-sm font-semibold text-[var(--ink)] disabled:opacity-40">Adjust balances</button><button type="button" onClick={openSettleUp} className="rounded-xl bg-[var(--brand-primary)] px-4 py-2.5 text-sm font-semibold text-white">Settle up</button></div>} />
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4"><Metric label="Owed to you" value={<AnimatedNumber value={Number(lent)} format={money} />} /><Metric label="You owe" value={<AnimatedNumber value={Number(borrowed)} format={money} />} /><Metric label="Net position" value={<AnimatedNumber value={Number(lent - borrowed)} format={money} />} /><Metric label="Active EMIs" value={String(emis.filter(row => row.status === 'ACTIVE').length)} /></div>
    {settlementNotice && <p role="status" className="rounded-xl border border-amber-500/20 bg-amber-500/10 px-4 py-3 text-sm text-amber-700">{settlementNotice}</p>}
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_17rem]">
      <section className="surface-panel min-w-0 rounded-2xl p-4 sm:p-5"><h2 className="mb-4 flex items-center gap-2 font-bold"><ReceiptText className="h-4 w-4 text-[var(--brand-primary)]" />Activity</h2><details className="mb-4 rounded-xl border border-[var(--line)] p-3"><summary className="cursor-pointer text-sm font-semibold text-[var(--ink)]">Filter activity</summary><div className="people-history-filters mt-3 grid grid-cols-2 gap-3"><label className="col-span-2 text-xs text-[var(--muted)]">Search history<input aria-label="Search history" value={historyQuery} onChange={e=>setHistoryQuery(e.target.value)} placeholder="Description or event..." className="mt-1 min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--surface-soft)] px-3 text-sm text-[var(--ink)]"/></label><label className="flex min-w-0 flex-col gap-1 text-xs text-[var(--muted)]">Type<AppSelect aria-label="History type" className="w-full min-w-0 min-h-11 rounded-xl border border-[var(--line)] bg-[var(--surface-soft)] px-3 text-sm text-[var(--ink)]" value={historyType} onChange={e=>setHistoryType(e.target.value)}><option value="all">All activity</option>{['Obligation','Transaction','Settlement','EMI','Adjustment'].map(v=><option key={v}>{v}</option>)}</AppSelect></label><label className="flex min-w-0 flex-col gap-1 text-xs text-[var(--muted)]">Direction<AppSelect aria-label="History direction" className="w-full min-w-0 min-h-11 rounded-xl border border-[var(--line)] bg-[var(--surface-soft)] px-3 text-sm text-[var(--ink)]" value={historyDirection} onChange={e=>setHistoryDirection(e.target.value)}><option value="all">Both directions</option><option value="lent">Owed to you / incoming</option><option value="borrowed">You owe / outgoing</option></AppSelect></label><label className="col-span-2 flex min-w-0 flex-col gap-1 text-xs text-[var(--muted)]">Status<AppSelect aria-label="History status" className="w-full min-w-0 min-h-11 rounded-xl border border-[var(--line)] bg-[var(--surface-soft)] px-3 text-sm text-[var(--ink)]" value={historyStatus} onChange={e=>setHistoryStatus(e.target.value)}><option value="all">All statuses</option>{Array.from(new Set(interactions.flatMap(i=>i.status?[i.status]:[]))).sort().map(v=><option key={v}>{v}</option>)}</AppSelect></label><label className="flex min-w-0 flex-col gap-1 text-xs text-[var(--muted)]">From<DateInput type="date" aria-label="History from" value={from} max={to||undefined} onChange={e=>setFrom(e.target.value)} className="mt-1 w-full min-w-0 rounded-xl border border-[var(--line)] bg-[var(--surface-soft)] px-2 py-2 text-[var(--ink)]"/></label><label className="flex min-w-0 flex-col gap-1 text-xs text-[var(--muted)]">To<DateInput type="date" aria-label="History to" value={to} min={from||undefined} onChange={e=>setTo(e.target.value)} className="mt-1 w-full min-w-0 rounded-xl border border-[var(--line)] bg-[var(--surface-soft)] px-2 py-2 text-[var(--ink)]"/></label><button type="button" onClick={()=>{setHistoryQuery('');setHistoryType('all');setHistoryDirection('all');setHistoryStatus('all');setFrom('');setTo('')}} className="col-span-2 justify-self-start text-xs font-semibold text-[var(--brand-primary)]">Reset filters</button></div></details>{busy ? <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin" /></div> : <div className="space-y-2">{filteredInteractions.map(item => { const Icon = item.kind === 'Transaction' ? (item.direction < 0 ? ArrowUpRight : ArrowDownLeft) : item.kind === 'EMI' ? CalendarClock : Wallet; return <div key={item.id} className="flex flex-wrap items-center gap-3 rounded-xl bg-[var(--surface)]/60 p-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]"><Icon className="h-4 w-4" /></span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{item.title}</span><span className="block truncate text-xs text-[var(--muted)]">{item.detail} · {item.kind}</span></span><span className="text-right"><span className="block text-sm font-semibold">{<AnimatedNumber value={Number(item.amount)} format={(_motionAmount) => money(_motionAmount)} />}</span><span className="text-[10px] text-[var(--muted)]">{item.date ? formatIndiaDate(item.date) : ''}</span></span>{item.kind === 'Obligation' && item.canSettle && item.obligation && ['ACCEPTED', 'ACTIVE', 'PENDING'].includes(item.obligation.status) && <button type="button" onClick={() => setSettlingObligation(item.obligation || null)} className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500">{item.obligation && owedToViewer(item.obligation,viewerId)?'Record received':'Settle / Pay'}</button>}</div> })}{!filteredInteractions.length && <p className="py-10 text-center text-sm text-[var(--muted)]">No activity matches these filters.</p>}</div>}</section>
      <aside className="surface-panel h-fit rounded-2xl p-4"><h2 className="mb-3 font-bold">Relationship</h2><p className="text-sm text-[var(--muted)]">{active.length} active obligation{active.length === 1 ? '' : 's'}</p><p className="mt-2 text-sm text-[var(--muted)]">{settlements.length} settlement record{settlements.length === 1 ? '' : 's'}</p><Link to={`/ledger?${kind === 'profile' ? `profile_id=${id}` : `contact_id=${id}`}`} className="mt-4 inline-flex text-sm font-semibold text-[var(--brand-primary)]">View ledger →</Link></aside>
    </div>
    {kind==='profile'&&<DebtAdjustmentApprovals personId={id} onResolved={()=>void snapshot.refresh()}/>}
    <DebtAdjustmentModal open={adjustOpen} name={name} personId={id} kind={kind} lent={lent} borrowed={borrowed} onClose={()=>setAdjustOpen(false)} onSuccess={()=>{void snapshot.refresh();setSettlementNotice(kind==='profile'?'Adjustment sent for approval. Balances stay unchanged until accepted.':'Balances adjusted. No cash was transferred.')}}/>
    <SettleDebtModal isOpen={Boolean(settlingObligation)} obligation={settlingObligation} onClose={() => { setSettlingObligation(null); void snapshot.refresh() }} />
  </div>
}

function Metric({ label, value }: { label: string; value: ReactNode }) { return <section className="surface-panel rounded-2xl p-4"><p className="text-xs text-[var(--muted)]">{label}</p><p className="mt-1 truncate text-lg font-bold">{value}</p></section> }
