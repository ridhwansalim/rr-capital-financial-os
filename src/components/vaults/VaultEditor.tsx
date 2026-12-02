import AppSelect from '../ui/AppSelect'
import ModalSelectionMotion from '../ui/ModalSelectionMotion'
import DateInput from '../ui/DateInput'
import { useRef, useState, type FormEvent } from 'react'
import { Gift, Heart, Home, Loader2, PiggyBank, Plane, Plus, Shield } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { createSavingsVault, updateSavingsVault, dispatchSavingsVaultChange, type SavingsVault } from '../../lib/savingsVaults'
import { safeCaughtErrorMessage } from '../../lib/safeErrorMessages'
import { openingBalanceForAccountType, toIndiaDateInputValue } from '../../lib/financeDate'
export const vaultColors = ['emerald', 'indigo', 'amber', 'rose', 'cyan', 'violet']
export const vaultIcons = [
  { id: 'vault', name: 'Vault', Icon: PiggyBank }, { id: 'home', name: 'Home', Icon: Home },
  { id: 'travel', name: 'Travel', Icon: Plane }, { id: 'health', name: 'Health', Icon: Heart },
  { id: 'security', name: 'Emergency', Icon: Shield }, { id: 'gift', name: 'Gift', Icon: Gift },
]


export default function VaultEditor({ownerId, vault, onSaved, onCancel, onBusyChange, inModal=false}: {ownerId:string;vault?:SavingsVault;onSaved:()=>void;onCancel?:()=>void;onBusyChange?:(busy:boolean)=>void;inModal?:boolean}) {
  const editing = Boolean(vault)
  const [name,setName] = useState(vault?.name || '')
  const [target,setTarget] = useState(vault ? String(vault.target_amount) : '')
  const [deadline,setDeadline] = useState(vault?.target_date || '')
  const [color,setColor] = useState(vault?.color || 'emerald')
  const [icon,setIcon] = useState(vault?.icon || 'vault')
  const [exclude,setExclude] = useState(vault?.exclude_from_liquidity ?? true)
  const [opening,setOpening] = useState('0')
  const [openingDate,setOpeningDate] = useState(toIndiaDateInputValue)
  const requestId = useRef(crypto.randomUUID())
  const [busy,setBusy] = useState(false), saving = useRef(false)
  const [error,setError] = useState('')
  const submitVault = async (event:FormEvent) => {
    event.preventDefault()
    if (saving.current || !ownerId) return
    const targetAmount=Number(target || 0)
    if (!name.trim() || !Number.isFinite(targetAmount) || targetAmount<0 || (deadline && targetAmount<=0)) {setError('Enter a vault name and a valid target amount (greater than zero when a target date is set).');return}
    saving.current=true;setBusy(true);onBusyChange?.(true);setError('')
    try {
      const {data,error:authError}=await supabase.auth.getSession()
      if(authError || data.session?.user.id!==ownerId)throw new Error('This signed-in account changed. Reopen the vault form.')
      const input={name:name.trim(),target_amount:targetAmount,target_date:deadline || null,color,icon,exclude_from_liquidity:exclude}
      if(vault)await updateSavingsVault(vault.id,input)
      else {
        const openingAmount = openingBalanceForAccountType(opening || '0','cash')
        if (!openingDate || openingDate > toIndiaDateInputValue()) throw new Error('Choose a tracking start date up to today.')
        await createSavingsVault({...input,id:requestId.current,user_id:ownerId,opening_balance:openingAmount,opening_date:openingDate})
      }
      dispatchSavingsVaultChange();onSaved()
    } catch(error) {setError(safeCaughtErrorMessage(error,'Could not save this savings vault.'))}
    finally {saving.current=false;setBusy(false);onBusyChange?.(false)}
  }
  return ( <ModalSelectionMotion selectionKey={inModal?`${icon}:${color}:${exclude}`:undefined}><form onSubmit={event => void submitVault(event)} className={inModal?"fm-form":"mt-4"}><div className={inModal?"fm-body":"space-y-4"}>
          <label className="block text-xs font-semibold text-[var(--muted)]">Vault name<input value={name} onChange={event => setName(event.target.value)} maxLength={80} required placeholder="Emergency fund" className="mt-1 min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 text-sm text-[var(--ink)]" /></label>
          {!editing && <>
            <div className="grid min-w-0 grid-cols-2 gap-3">
              <label className="min-w-0 text-xs font-semibold text-[var(--muted)]">Starting balance (₹)<input aria-label="Starting balance" type="number" min="0" max="9999999999.99" step="0.01" required value={opening} onChange={event=>setOpening(event.target.value)} className="mt-1 min-h-11 w-full min-w-0 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 text-sm text-[var(--ink)]" /></label>
              <label className="min-w-0 text-xs font-semibold text-[var(--muted)]">Start tracking from<DateInput aria-label="Start tracking from" required max={toIndiaDateInputValue()} value={openingDate} onChange={event=>setOpeningDate(event.target.value)} className="mt-1 min-h-11 w-full min-w-0 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 text-sm text-[var(--ink)]" /></label>
            </div>
            <p role="note" className="text-xs leading-5 text-[var(--muted)]">Vault money is held separately from your bank and cash balances. The starting amount adds savings to net worth without recording income. Later transfers move money between the vault and an account.</p>
          </>}
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
          <label className="block text-xs font-semibold text-[var(--muted)]">Target amount<input type="number" min="0" step="0.01" value={target} onChange={event => setTarget(event.target.value)} placeholder="0" className="mt-1 min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 text-sm text-[var(--ink)]" /></label>
          <label className="block text-xs font-semibold text-[var(--muted)]">Target date (optional)<DateInput value={deadline} onChange={event=>setDeadline(event.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 text-sm text-[var(--ink)]" /></label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs font-semibold text-[var(--muted)]">Icon<AppSelect value={icon} onChange={event => setIcon(event.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 text-sm text-[var(--ink)]">{vaultIcons.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</AppSelect></label>
            <label className="block text-xs font-semibold text-[var(--muted)]">Color<AppSelect value={color} onChange={event => setColor(event.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 text-sm capitalize text-[var(--ink)]">{vaultColors.map(value => <option key={value} value={value}>{value}</option>)}</AppSelect></label>
          </div>
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[var(--line)] p-3 text-sm"><input type="checkbox" checked={exclude} onChange={event => setExclude(event.target.checked)} className="mt-0.5 accent-emerald-500" /><span><strong className="block text-[var(--ink)]">Exclude from spendable liquidity</strong><span className="mt-0.5 block text-xs leading-5 text-[var(--muted)]">This vault remains part of net worth, but is excluded from spendable cash.</span></span></label>
          {error && <p role="alert" className="rounded-xl bg-rose-500/10 p-3 text-sm text-rose-500">{error}</p>}
          </div><div className={inModal?"fm-footer flex flex-wrap gap-2":"mt-4 flex flex-wrap gap-2"}><button type="submit" disabled={busy || !ownerId} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--brand-primary)] px-4 text-sm font-semibold text-white disabled:opacity-50">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}{editing ? 'Save changes' : 'Create vault'}</button>{onCancel && <button type="button" disabled={busy} onClick={onCancel} className="min-h-11 rounded-xl border border-[var(--line)] px-4 text-sm font-semibold">{editing?'Cancel edit':'Cancel'}</button>}</div>
        </form></ModalSelectionMotion>)
}
