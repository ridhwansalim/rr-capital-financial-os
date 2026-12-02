import AppSelect from '../components/ui/AppSelect'
import DateInput from '../components/ui/DateInput'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowDownLeft, ArrowLeft, ArrowUpRight, Loader2, Pencil, PiggyBank, Trash2 } from 'lucide-react'
import PageHeader from '../components/PageHeader'
import MaskedVaultBalance from '../components/MaskedVaultBalance'
import { VaultBalanceStatus, VaultBalanceVisibilityProvider, useVaultBalanceVisibility } from '../components/VaultBalanceVisibility'
import VaultEditor, {vaultIcons} from '../components/vaults/VaultEditor'
import FinancialModal from '../components/ui/FinancialModal'
import TransactionModal, {type TransactionDraft} from '../components/TransactionModal'
import { useSavingsVaults } from '../hooks/useSavingsVaults'
import { usePageSnapshot } from '../lib/pageData'
import { deleteSavingsVault, dispatchSavingsVaultChange, loadSavingsVaultHistory, loadSavingsPlanningHistory, type SavingsVault, type SavingsVaultHistoryRow } from '../lib/savingsVaults'
import { formatIndiaDate, formatIndiaDateInputValue, toIndiaDateInputValue } from '../lib/financeDate'
import { formatINR } from '../lib/formatCurrency'
import { vaultChoice } from '../lib/vaultTransfer'
import '../styles/vault-detail.css'

export default function VaultDetail() {
  const {id=''}=useParams()
  const navigate=useNavigate()
  const {ownerId,vaults,loading,error,refresh}=useSavingsVaults()
  const vault=vaults.find(row=>row.id===id && row.user_id===ownerId)
  if(loading)return <div role="status" className="flex justify-center py-20"><Loader2 className="animate-spin"/><span className="sr-only">Loading vault details</span></div>
  if(!vault)return <div className="page-shell mx-auto max-w-6xl pb-32"><Link to="/vaults" className="surface-button inline-flex items-center gap-2 rounded-xl px-4 py-2"><ArrowLeft size={16}/>Savings</Link><section className="surface-panel mt-5 rounded-2xl p-6"><h1 className="text-xl font-bold">{error?'Could not load this vault':'Vault unavailable'}</h1><p className="mt-2 text-sm text-[var(--muted)]">{error?'Please retry loading your savings vaults.':'This vault is unavailable or belongs to a different account.'}</p>{error && <button type="button" onClick={()=>void refresh()} className="surface-button mt-4 rounded-xl px-4 py-2">Retry</button>}</section></div>
  return <VaultBalanceVisibilityProvider key={`${ownerId}:${id}`} ownerId={ownerId} group={false}><VaultDetailContent key={`${ownerId}:${id}`} vault={vault} onDeleted={()=>navigate('/vaults',{replace:true})}/></VaultBalanceVisibilityProvider>
}

function PrivateMoney({value}:{value:number}) {
  const visibility=useVaultBalanceVisibility()!
  return <span className="vault-private-number" aria-label={visibility.revealed?undefined:'Vault value hidden'}>{visibility.revealed?formatINR(value,2):'\u2022\u2022\u2022\u2022\u2022\u2022'}</span>
}

function VaultDetailContent({vault,onDeleted}:{vault:SavingsVault;onDeleted:()=>void}) {
  const visibility=useVaultBalanceVisibility()!
  const [editing,setEditing]=useState(false), [editBusy,setEditBusy]=useState(false)
  const [draft,setDraft]=useState<TransactionDraft|null>(null)
  const [deleting,setDeleting]=useState(false), [actionError,setActionError]=useState('')
  const [query,setQuery]=useState(''), [direction,setDirection]=useState('all'), [from,setFrom]=useState(''), [to,setTo]=useState(''), [page,setPage]=useState(0)
  const readHistory=useCallback((signal:AbortSignal)=>loadSavingsVaultHistory(vault.id,signal),[vault.id])
  const {data:history,isLoading,error,refresh}=usePageSnapshot(`vault:history:${vault.id}`,readHistory)
  const rows=history || []
  const month=toIndiaDateInputValue().slice(0,7)
  const totals=useMemo(()=>rows.reduce((sum,row)=>{
    const contribution=row.direction==='contribution', amount=Number(row.amount)
    if(contribution)sum.added+=amount;else sum.released+=amount
    if(formatIndiaDateInputValue(row.created_at).startsWith(month)){if(contribution)sum.monthAdded+=amount;else sum.monthReleased+=amount}
    return sum
  },{added:0,released:0,monthAdded:0,monthReleased:0}),[history,month])
  const matching=useMemo(()=>rows.filter(row=>{
    const date=formatIndiaDateInputValue(row.created_at)
    return (direction==='all' || row.direction===direction) && (!from || date>=from) && (!to || date<=to) && `${row.direction==='contribution'?'Added money contribution':'Released money withdrawal'} ${row.account?.name || ''} ${formatIndiaDate(row.created_at)}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())
  }),[history,direction,from,to,query])
  useEffect(()=>setPage(0),[direction,from,to,query])
  const currentPage=Math.min(page,Math.max(0,Math.ceil(matching.length/25)-1)), shown=matching.slice(currentPage*25,currentPage*25+25)
  const percent=vault.target_amount>0?Math.min(100,Math.max(0,vault.current_balance/vault.target_amount*100)):0
  const Icon=vaultIcons.find(item=>item.id===vault.icon)?.Icon || PiggyBank
  const openMovement=(withdrawal:boolean)=>setDraft({type:'transfer',amount:'',feeAmount:'',description:'',selectedAccount:withdrawal?vaultChoice(vault.id):'',targetAccount:withdrawal?'':vaultChoice(vault.id)})
  const remove=async()=>{
    if(deleting || !window.confirm(`Delete "${vault.name}"? This cannot be undone.`))return
    setDeleting(true);setActionError('')
    try{await deleteSavingsVault(vault.id);onDeleted();dispatchSavingsVaultChange()}
    catch{setActionError('Could not delete this vault. Vaults with movement history are retained.')}
    finally{setDeleting(false)}
  }
  const historyMoney=(value:number)=>history?<PrivateMoney value={value}/>:<span aria-label="History not loaded">?</span>
  const resetFilters=()=>{setQuery('');setDirection('all');setFrom('');setTo('')}
  return <div className="page-shell vault-detail-page mx-auto w-full max-w-6xl space-y-5 pb-32">
    <PageHeader title={vault.name} description="Savings held separately from your RR bank and cash accounts." icon={<Icon/>} action={<Link to="/vaults" className="surface-button inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold"><ArrowLeft size={16}/>Savings</Link>}/>
    {vault.opening_date && <p className="text-xs leading-5 text-[var(--muted)]">Starting balance <PrivateMoney value={vault.opening_balance || 0}/> · {formatIndiaDate(vault.opening_date)} · Separate savings added to net worth</p>}
    <div className="flex flex-wrap items-center gap-2">
      <span className="rounded-full bg-[var(--brand-primary)]/10 px-3 py-1.5 text-xs font-semibold text-[var(--brand-primary)]">{vault.exclude_from_liquidity?'Reserved from spendable cash':'Included in spendable cash'}</span>
      <button type="button" onClick={()=>setEditing(true)} className="surface-button inline-flex min-h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold"><Pencil size={16}/>Edit vault details</button>
      <button type="button" onClick={()=>openMovement(false)} className="vault-action-primary inline-flex min-h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold"><ArrowDownLeft size={16}/>Add money</button>
      <button type="button" onClick={()=>openMovement(true)} className="surface-button inline-flex min-h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold"><ArrowUpRight size={16}/>Withdraw</button>
      <VaultBalanceStatus/>
    </div>
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Metric title="Saved balance"><MaskedVaultBalance amount={vault.current_balance} ownerId={vault.user_id} className="text-lg font-bold sm:text-xl"/></Metric>
      <Metric title="Target">{vault.target_amount>0?<PrivateMoney value={vault.target_amount}/>:<span className="text-base">Not set</span>}</Metric>
      <Metric title="Added this month">{historyMoney(totals.monthAdded)}</Metric>
      <Metric title="Released this month">{historyMoney(totals.monthReleased)}</Metric>
    </div>
    <section className="surface-panel rounded-2xl p-4 sm:p-5" aria-label="Target progress">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold">Target progress</h2><span className="text-sm text-[var(--muted)]">{vault.target_amount>0?(visibility.revealed?`${percent.toFixed(0)}% saved`:'Progress hidden'):'Set a target to track progress'}</span></div>
      <div className="h-2 overflow-hidden rounded-full bg-[var(--line)]" {...(visibility.revealed && vault.target_amount>0?{role:'progressbar','aria-label':'Vault target progress','aria-valuenow':Math.round(percent),'aria-valuemin':0,'aria-valuemax':100}:{'aria-hidden':true as const})}><div className="h-full rounded-full bg-[var(--brand-primary)] transition-[width] duration-700" style={{width:visibility.revealed?`${percent}%`:'0%'}}/></div>
      <p className="mt-3 text-xs text-[var(--muted)]">{vault.target_amount>0?<><PrivateMoney value={Math.max(0,vault.target_amount-vault.current_balance)}/> remaining to target</>:'No target amount is set for this vault.'}</p>
    </section>
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <section className="surface-panel min-w-0 rounded-2xl p-4 sm:p-5">
        <div className="mb-4 flex items-center justify-between gap-2"><h2 className="font-bold">Vault history</h2><span className="text-xs text-[var(--muted)]">{history?`${rows.length} entries`:'Loading history'}</span></div>
        <div className="vault-history-controls mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
          <label>Search history<input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Activity or account"/></label>
          <label>Movement<AppSelect aria-label="Movement" value={direction} onChange={e=>setDirection(e.target.value)}><option value="all">All movements</option><option value="contribution">Added money</option><option value="withdrawal">Released money</option></AppSelect></label>
          <label>From<DateInput type="date" value={from} max={to || undefined} onChange={e=>setFrom(e.target.value)}/></label>
          <label>To<DateInput type="date" value={to} min={from || undefined} onChange={e=>setTo(e.target.value)}/></label>
        </div>
        {error && <div role="alert" className="mb-3 rounded-xl bg-[var(--surface-soft)] p-3 text-sm"><p>{history?'Could not refresh vault history. Showing the last loaded entries.':'Could not load vault history.'}</p><button type="button" onClick={()=>void refresh()} className="mt-2 font-semibold text-[var(--brand-primary)]">Retry history</button></div>}
        {isLoading?<div role="status" className="flex justify-center py-12"><Loader2 className="animate-spin"/><span className="sr-only">Loading vault history</span></div>:<>
          <div className="vault-history-list space-y-2">{shown.map(row=><HistoryRow key={row.id} row={row}/>)}
            {!shown.length && !error && <p className="py-8 text-center text-sm text-[var(--muted)]">{rows.length?'No movements match these filters.':'No vault activity yet.'}</p>}
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] pt-3 text-xs text-[var(--muted)]"><span>{matching.length?`${currentPage*25+1}\u2013${Math.min((currentPage+1)*25,matching.length)} of ${matching.length}`:'0 entries'}</span><div className="flex items-center gap-2">{(query || direction!=='all' || from || to) && <button type="button" onClick={resetFilters} className="rounded-lg border border-[var(--line)] px-3 py-2">Clear filters</button>}<button type="button" disabled={currentPage===0} onClick={()=>setPage(currentPage-1)} className="rounded-lg border border-[var(--line)] px-3 py-2 disabled:opacity-40">Previous</button><button type="button" disabled={(currentPage+1)*25>=matching.length} onClick={()=>setPage(currentPage+1)} className="rounded-lg border border-[var(--line)] px-3 py-2 disabled:opacity-40">Next</button></div></div>
        </>}
      </section>
      <aside className="space-y-4">
        <section className="surface-panel rounded-2xl p-4"><h2 className="mb-3 font-bold">Vault details</h2><dl className="space-y-3 text-sm">
          {vault.target_date && <Detail label="Target date">{formatIndiaDate(vault.target_date)}</Detail>}<Detail label="Created">{formatIndiaDate(vault.created_at)}</Detail><Detail label="Last updated">{formatIndiaDate(vault.updated_at)}</Detail>
          <Detail label="Total added">{historyMoney(totals.added)}</Detail><Detail label="Total released">{historyMoney(totals.released)}</Detail>
          <Detail label="Spendable liquidity">{vault.exclude_from_liquidity?'Reserved funds excluded':'Included'}</Detail>
          <Detail label="Style">{vaultIcons.find(item=>item.id===vault.icon)?.name || 'Vault'} &middot; {vault.color}</Detail>
        </dl><p className="mt-4 border-t border-[var(--line)] pt-3 text-xs leading-5 text-[var(--muted)]">Vault movements keep bank balances and net worth unchanged. Reserved funds reduce spendable cash when exclusion is enabled.</p></section>
        <section className="surface-panel rounded-2xl p-4"><h2 className="font-bold">Manage vault</h2><p className="mt-2 text-xs leading-5 text-[var(--muted)]">Vaults with movement or earlier planning history are retained for their records.</p>{vault.current_balance===0 && !vault.legacy_goal_id && history?.length===0 && <button type="button" disabled={deleting} onClick={()=>void remove()} className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-xl border border-[var(--line)] px-3 text-sm font-semibold text-[var(--error)]"><Trash2 size={16}/>Delete empty vault</button>}{actionError && <p role="alert" className="mt-2 text-xs text-[var(--error)]">{actionError}</p>}</section>
      </aside>
    </div>
    {vault.legacy_goal_id && <PlanningHistory vaultId={vault.id}/>}
    {editing && <FinancialModal title="Edit savings vault" eyebrow="Savings vault" onClose={()=>setEditing(false)} busy={editBusy}><VaultEditor inModal ownerId={vault.user_id} vault={vault} onBusyChange={setEditBusy} onCancel={()=>setEditing(false)} onSaved={()=>setEditing(false)}/></FinancialModal>}
    {draft && <TransactionModal isOpen initialDraft={draft} onClose={()=>setDraft(null)}/>}
  </div>
}

function Metric({title,children}:{title:string;children:React.ReactNode}) {return <section className="surface-panel min-w-0 rounded-2xl p-4"><h2 className="text-xs text-[var(--muted)]">{title}</h2><div className="mt-2 break-words text-lg font-bold sm:text-xl">{children}</div></section>}
function Detail({label,children}:{label:string;children:React.ReactNode}) {return <div className="flex justify-between gap-3"><dt className="text-[var(--muted)]">{label}</dt><dd className="min-w-0 break-words text-right font-medium">{children}</dd></div>}
function HistoryRow({row}:{row:SavingsVaultHistoryRow}) {
  const visibility=useVaultBalanceVisibility()!
  const added=row.direction==='contribution', Icon=added?ArrowDownLeft:ArrowUpRight
  return <article className="vault-history-row rounded-xl bg-[var(--surface-soft)] p-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]"><Icon size={16}/></span><div className="min-w-0 flex-1"><p className="text-sm font-semibold">{added?'Added money':'Released money'}</p><p className="text-xs text-[var(--muted)]">{formatIndiaDate(row.created_at)}</p>{row.account?<Link className="mt-1 block truncate text-xs text-[var(--brand-primary)]" to={`/accounts/${row.account.id}`}>{row.account.name}</Link>:<span className="text-xs text-[var(--muted)]">Account unavailable</span>}</div><span className="vault-history-amount text-right text-sm font-bold">{visibility.revealed?(added?'+':'\u2212'):''}<PrivateMoney value={row.amount}/></span></article>
}

function PlanningHistory({vaultId}:{vaultId:string}) {
  const [open,setOpen]=useState(false)
  return <section className="surface-panel rounded-2xl p-4 sm:p-5"><button type="button" aria-expanded={open} className="flex min-h-10 w-full items-center justify-between gap-3 text-left font-bold" onClick={()=>setOpen(!open)}>Earlier planning history<span aria-hidden="true">{open?'−':'+'}</span></button><p className="mt-1 text-xs leading-5 text-[var(--muted)]">These earlier goal entries are preserved for reference. They did not reserve money and are excluded from the funded balance above.</p>{open && <PlanningHistoryRows vaultId={vaultId}/>}</section>
}
function PlanningHistoryRows({vaultId}:{vaultId:string}) {
  const read=useCallback((signal:AbortSignal)=>loadSavingsPlanningHistory(vaultId,signal),[vaultId])
  const {data,isLoading,error,refresh}=usePageSnapshot(`vault:planning:${vaultId}`,read)
  const [page,setPage]=useState(0)
  const rows=data || [], last=Math.max(0,Math.ceil(rows.length/25)-1), current=Math.min(page,last)
  return <div className="mt-4">{error && <p role="alert" className="text-sm">Could not load earlier planning history. <button type="button" className="underline" onClick={()=>void refresh()}>Retry</button></p>}{isLoading?<p role="status" className="text-sm">Loading planning history</p>:<><div className="vault-history-list space-y-2">{rows.slice(current*25,current*25+25).map(row=><article key={row.id} className="flex items-start justify-between gap-3 rounded-xl bg-[var(--surface-soft)] p-3 text-sm"><div className="min-w-0"><p className="font-medium">Planning contribution</p><p className="text-xs text-[var(--muted)]">{formatIndiaDate(row.contributed_on)}</p>{row.note && <p className="mt-1 break-words text-xs text-[var(--muted)]">{row.note}</p>}</div><PrivateMoney value={row.amount}/></article>)}{!rows.length && !error && <p className="text-sm text-[var(--muted)]">No earlier planning entries.</p>}</div>{rows.length>25 && <div className="mt-3 flex items-center justify-between gap-2 text-xs"><span>{current*25+1}–{Math.min((current+1)*25,rows.length)} of {rows.length}</span><button type="button" disabled={!current} onClick={()=>setPage(current-1)} className="surface-button rounded-lg p-2 disabled:opacity-40">Previous</button><button type="button" disabled={current===last} onClick={()=>setPage(current+1)} className="surface-button rounded-lg p-2 disabled:opacity-40">Next</button></div>}</>}</div>
}
