import {safeCaughtErrorMessage} from '../lib/safeErrorMessages'
import { formatIndiaDate } from '../lib/financeDate'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Loader2, PiggyBank, Plus, Sparkles, Wallet } from 'lucide-react'
import PageHeader from '../components/PageHeader'
import FinancialModal from '../components/ui/FinancialModal'
import MaskedVaultBalance from '../components/MaskedVaultBalance'
import { VaultBalanceStatus, VaultBalanceVisibilityProvider } from '../components/VaultBalanceVisibility'
import VaultEditor, { vaultIcons } from '../components/vaults/VaultEditor'
import { formatINR } from '../lib/formatCurrency'
import { deleteSavingsVault, dispatchSavingsVaultChange, type SavingsVault } from '../lib/savingsVaults'
import TransactionModal, { type TransactionDraft } from '../components/TransactionModal'
import { vaultChoice } from '../lib/vaultTransfer'
import { useSavingsVaults } from '../hooks/useSavingsVaults'
import '../styles/vault-detail.css'

export default function SavingsVaults() {
  const {ownerId,vaults,loading,error:vaultLoadError,refresh}=useSavingsVaults()
  const [editing,setEditing]=useState<SavingsVault|null>(null)
  const [editorOpen,setEditorOpen]=useState(false)
  const [transferDraft,setTransferDraft]=useState<TransactionDraft|null>(null)
  const [busy,setBusy]=useState(false), [error,setError]=useState('')
  const clearForm=()=>{setEditorOpen(false);setEditing(null)}
  const openCreate=()=>{setEditing(null);setEditorOpen(true)}
  const startEdit=(vault:SavingsVault)=>{setEditing(vault);setEditorOpen(true)}
  const removeVault=async(vault:SavingsVault)=>{
    if(busy || !window.confirm(`Delete "${vault.name}"? A vault with movement history cannot be deleted.`))return
    setBusy(true);setError('')
    try{await deleteSavingsVault(vault.id);await refresh();dispatchSavingsVaultChange()}
    catch(error){setError(safeCaughtErrorMessage(error,'Could not delete this vault.'))}
    finally{setBusy(false)}
  }
  const openMovement=(vault:SavingsVault,withdrawal:boolean)=>setTransferDraft({type:'transfer',amount:'',feeAmount:'',description:'',selectedAccount:withdrawal?vaultChoice(vault.id):'',targetAccount:withdrawal?'':vaultChoice(vault.id)})
  const colorClass:Record<string,string>={emerald:'bg-emerald-500/15 text-emerald-500',indigo:'bg-indigo-500/15 text-indigo-500',amber:'bg-amber-500/15 text-amber-500',rose:'bg-rose-500/15 text-rose-500',cyan:'bg-cyan-500/15 text-cyan-500',violet:'bg-violet-500/15 text-violet-500'}
  return <div className="page-shell mx-auto w-full max-w-7xl pb-32">
    <PageHeader title="Savings" description="One place for your vaults, goals, and reserved money." icon={<PiggyBank/>} action={<div className="flex flex-wrap items-center gap-2"><Link to="/accounts" className="surface-button inline-flex min-h-10 items-center gap-2 rounded-xl px-3 text-sm font-semibold"><Wallet size={16}/>Accounts</Link><button type="button" disabled={!ownerId || busy} onClick={openCreate} className="vault-action-primary inline-flex min-h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold disabled:opacity-50"><Plus size={16}/>Create vault</button></div>}/>
      <VaultBalanceVisibilityProvider ownerId={ownerId}><section className="min-w-0">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-lg font-bold">Your savings</h2><p className="text-xs text-[var(--muted)]">Open a vault for details. Tap an eye to reveal balances.</p></div><div className="vault-heading-actions"><span className="text-xs font-semibold text-[var(--muted)]">{vaults.length} vaults</span><VaultBalanceStatus/></div></div>
        {vaults.some(vault=>vault.legacy_goal_id) && <p className="mb-4 rounded-xl bg-[var(--surface-soft)] px-4 py-3 text-xs leading-5 text-[var(--muted)]">Your previous goals are here. Earlier planning entries are kept in each vault's details; only starting balances and recorded vault movements count toward funded savings.</p>}
        {vaultLoadError && <p role="alert" className="mb-3 text-sm text-[var(--error)]">{vaultLoadError}</p>}
        {loading?<div className="flex justify-center py-12"><Loader2 className="animate-spin"/></div>:vaults.length?<div className="vault-overview-grid grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">{vaults.map(vault=>{
          const VaultIcon=vaultIcons.find(item=>item.id===vault.icon)?.Icon || Sparkles
          const percent=vault.target_amount>0?Math.min(100,vault.current_balance/vault.target_amount*100):0
        return <article key={vault.id} className="vault-summary-card surface-panel rounded-2xl border border-[var(--line)] p-4">
          <div className="flex items-start justify-between gap-3"><Link to={`/vaults/${vault.id}`} aria-label={`Open ${vault.name}`} className="vault-card-link flex min-w-0 items-center gap-3 text-left"><span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${colorClass[vault.color] || colorClass.emerald}`}><VaultIcon className="h-5 w-5" /></span><span className="min-w-0"><strong className="block truncate text-sm">{vault.name}</strong><span className="text-[10px] text-[var(--muted)]">{vault.exclude_from_liquidity ? 'Reserved from spendable cash' : 'Included in spendable cash'}</span></span></Link><button type="button" onClick={() => startEdit(vault)} className="rounded-lg border border-[var(--line)] px-2.5 py-1.5 text-xs font-semibold">Edit</button></div>
          <div className="mt-4 flex items-center justify-between gap-2"><span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">Saved</span><MaskedVaultBalance amount={vault.current_balance} ownerId={vault.user_id} className="text-base font-bold" /></div>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[var(--line)]"><div className={`h-full rounded-full ${vault.color === 'rose' ? 'bg-rose-500' : vault.color === 'amber' ? 'bg-amber-500' : vault.color === 'indigo' ? 'bg-indigo-500' : vault.color === 'cyan' ? 'bg-cyan-500' : vault.color === 'violet' ? 'bg-violet-500' : 'bg-emerald-500'}`} style={{ width: `${percent}%` }} /></div>
          <div className="mt-1 flex justify-between text-[10px] text-[var(--muted)]"><span>{vault.target_amount > 0 ? `Target ${formatINR(vault.target_amount)}` : 'No target set'}</span><span>{vault.target_amount > 0 ? `${percent.toFixed(0)}%` : ''}</span></div>
          {vault.target_date && <p className="mt-2 text-xs text-[var(--muted)]">Target by {formatIndiaDate(vault.target_date)}</p>}
          <div className="mt-3 grid grid-cols-2 gap-2"><button type="button" onClick={() => openMovement(vault,false)} className="min-h-9 rounded-lg bg-emerald-500/10 text-xs font-semibold text-emerald-600">Add money</button><button type="button" onClick={() => openMovement(vault,true)} className="min-h-9 rounded-lg bg-[var(--surface-soft)] text-xs font-semibold">Withdraw</button></div>
          {vault.current_balance === 0 && !vault.legacy_goal_id && <button type="button" onClick={() => void removeVault(vault)} disabled={busy} className="mt-2 min-h-8 w-full text-[10px] font-semibold text-rose-500 disabled:opacity-50">Delete empty vault</button>}
        </article>
      })}</div>:<p className="surface-panel rounded-2xl p-6 text-sm text-[var(--muted)]">Create a vault to set aside money for a goal or reserve.</p>}
        {error && <p role="alert" className="mt-3 text-sm text-[var(--error)]">{error}</p>}
      </section></VaultBalanceVisibilityProvider>
    {ownerId && editorOpen && <FinancialModal title={editing?'Edit savings vault':'Create a savings vault'} eyebrow="Savings vault" onClose={clearForm} busy={busy}><VaultEditor inModal ownerId={ownerId} vault={editing || undefined} onSaved={()=>{clearForm();void refresh()}} onCancel={clearForm} onBusyChange={setBusy}/></FinancialModal>}
    {transferDraft && <TransactionModal isOpen initialDraft={transferDraft} onClose={()=>setTransferDraft(null)}/>}
  </div>
}
