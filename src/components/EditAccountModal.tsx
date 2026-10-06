import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { X, IndianRupee, Loader2, Trash2, AlertTriangle, Pencil, Search, Users, CreditCard } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useModalBack } from '../lib/useModalBack'
import { safeCaughtErrorMessage } from '../lib/safeErrorMessages'
import { openingBalanceForAccountType, toIndiaDateInputValue } from '../lib/financeDate'

type Member = { id: string; profile_id: string; status: string; invited_by: string }
type Profile = { id: string; full_name: string | null; username: string | null }
type CreditGroup = { id: string; name: string; credit_limit: number }
type CreditCardOption = { id: string; name: string; credit_limit_group_id: string | null }
interface Account {
  id: string; name: string; type: string; credit_limit: number; balance: number; institution?: string | null; card_network?: string | null
  opening_balance?: number; opening_date?: string; statement_day?: number | null; due_day?: number | null; notes?: string | null; credit_limit_group_id?: string | null; last_four?: string | null
}
interface EditAccountModalProps { isOpen: boolean; onClose: () => void; onSuccess: () => void; account: Account | null }
const isCreditType = (type: string) => ['credit_card','credit','pay_later'].includes(type)

export default function EditAccountModal({ isOpen, onClose, onSuccess, account }: EditAccountModalProps) {
  const [name, setName] = useState('')
  const [type, setType] = useState('bank')
  const [institution, setInstitution] = useState('')
  const [cardNetwork, setCardNetwork] = useState('')
  const [lastFour, setLastFour] = useState('')
  const [creditLimit, setCreditLimit] = useState('')
  const [openingBalance, setOpeningBalance] = useState('')
  const [openingDate, setOpeningDate] = useState('')
  const [adjustment, setAdjustment] = useState('')
  const [statementDay, setStatementDay] = useState('')
  const [dueDay, setDueDay] = useState('')
  const [notes, setNotes] = useState('')
  const [creditGroups, setCreditGroups] = useState<CreditGroup[]>([])
  const [otherCreditCards, setOtherCreditCards] = useState<CreditCardOption[]>([])
  const [creditGroupId, setCreditGroupId] = useState('')
  const [linkCreditAccountId, setLinkCreditAccountId] = useState('')
  const [createGroup, setCreateGroup] = useState(false)
  const [newGroupName, setNewGroupName] = useState('')
  const [members, setMembers] = useState<Member[]>([])
  const [memberLabels, setMemberLabels] = useState<Record<string,string>>({})
  const [memberSearch, setMemberSearch] = useState('')
  const [memberResults, setMemberResults] = useState<Profile[]>([])
  const [hasLedgerHistory, setHasLedgerHistory] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false)
  const dirty = useMemo(() => Boolean(account && (name !== account.name || type !== account.type || institution !== (account.institution || '') || cardNetwork !== (account.card_network || '') || lastFour !== (account.last_four || '') || creditLimit !== String(account.credit_limit || '') || statementDay !== String(account.statement_day || '') || dueDay !== String(account.due_day || '') || notes !== (account.notes || '') || creditGroupId !== (account.credit_limit_group_id || '') || Boolean(linkCreditAccountId) || adjustment !== '' || (!hasLedgerHistory && (openingBalance !== String(isCreditType(account.type) ? Math.abs(account.opening_balance || 0) : account.opening_balance || 0) || openingDate !== (account.opening_date || ''))))), [account,name,type,institution,cardNetwork,lastFour,creditLimit,statementDay,dueDay,notes,creditGroupId,linkCreditAccountId,adjustment,hasLedgerHistory,openingBalance,openingDate])
  useModalBack(isOpen, onClose, dirty, 'Discard your account changes and close the dialog?')

  useEffect(() => {
    if (!account || !isOpen) return
    setName(account.name); setType(account.type); setInstitution(account.institution || ''); setCardNetwork(account.card_network || ''); setLastFour(account.last_four || '')
    setCreditLimit(String(account.credit_limit || '')); setOpeningBalance(String(isCreditType(account.type) ? Math.abs(account.opening_balance || 0) : account.opening_balance || 0)); setOpeningDate(account.opening_date || '')
    setStatementDay(String(account.statement_day || '')); setDueDay(String(account.due_day || '')); setNotes(account.notes || '')
    setCreditGroupId(account.credit_limit_group_id || ''); setLinkCreditAccountId(''); setAdjustment(''); setIsConfirmingDelete(false)
    void Promise.all([
      supabase.from('transactions').select('id').or(`from_account_id.eq.${account.id},to_account_id.eq.${account.id}`).limit(1),
      supabase.from('account_members').select('id,profile_id,status,invited_by').eq('account_id',account.id),
      supabase.from('shared_credit_limit_groups').select('id,name,credit_limit').order('name'),
      supabase.from('accounts').select('id,name,credit_limit_group_id').in('type',['credit','credit_card','pay_later']).neq('id',account.id).order('name'),
    ]).then(async ([txResult,memberResult,groupResult,cardResult]) => {
      setHasLedgerHistory(Boolean(txResult.data?.length))
      const nextMembers = (memberResult.data || []) as Member[]
      setMembers(nextMembers)
      setCreditGroups((groupResult.data || []) as CreditGroup[])
      setOtherCreditCards(((cardResult.data || []) as CreditCardOption[]).filter(card => !card.credit_limit_group_id))
      if (nextMembers.length) {
        const labels = await supabase.rpc('profile_labels', { p_profile_ids: nextMembers.map(member => member.profile_id) })
        const map: Record<string,string> = {}
        ;(labels.data || []).forEach((row: {id:string;full_name:string|null;username:string|null}) => { map[row.id] = row.full_name || row.username || 'RR Capital member' })
        setMemberLabels(map)
      } else setMemberLabels({})
    })
  }, [account,isOpen])

  useEffect(() => {
    const term = memberSearch.trim()
    if (!isOpen || term.length < 2) { setMemberResults([]); return }
    const timer = window.setTimeout(async () => {
      const [{ data: { user } }, result] = await Promise.all([supabase.auth.getUser(), supabase.rpc('search_users', { search_term: term })])
      if (!result.error) setMemberResults(((result.data || []) as Profile[]).filter(profile => profile.id !== user?.id && !members.some(member => member.profile_id === profile.id)).slice(0,5))
    }, 300)
    return () => window.clearTimeout(timer)
  }, [memberSearch,isOpen,members])

  const handleClose = (discard = false) => {
    if (!discard && dirty && !window.confirm('Discard your account changes and close the dialog?')) return
    onClose()
  }

  const handleUpdate = async (event: FormEvent) => {
    event.preventDefault(); if (!account) return
    setIsSubmitting(true)
    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) throw new Error('Not authenticated')
      let groupId: string | null = creditGroupId || null
      let newlyCreatedGroupId: string | null = null
      if (isCreditType(type) && (createGroup || linkCreditAccountId)) {
        const { data, error } = await supabase.from('shared_credit_limit_groups').insert({ owner_id:user.id,name:newGroupName.trim() || `${name} shared pool`,credit_limit:Number(creditLimit) }).select('id').single()
        if (error) throw error
        groupId = data.id; newlyCreatedGroupId = data.id
      }
      const payload: Record<string,unknown> = {
        p_account_id:account.id, p_name:name.trim(), p_type:type,
        p_institution:institution.trim() || null, p_card_network:isCreditType(type) ? cardNetwork || null : null, p_last_four:lastFour.trim() || null,
        p_credit_limit:isCreditType(type) ? Number(creditLimit || creditGroups.find(group => group.id === groupId)?.credit_limit || 0) : 0,
        p_credit_limit_group_id:isCreditType(type) ? groupId : null,
        p_statement_day:statementDay ? Number(statementDay) : null,
        p_due_day:dueDay ? Number(dueDay) : null, p_notes:notes.trim() || null,
        p_opening_balance:!hasLedgerHistory ? openingBalanceForAccountType(openingBalance,type) : Number(account.opening_balance || 0),
        p_opening_date:!hasLedgerHistory && openingDate ? openingDate : account.opening_date || null,
        p_adjustment:Number(adjustment || 0), p_link_credit_account_id:linkCreditAccountId || null,
      }
      const { error: updateError } = await supabase.rpc('update_account_profile_and_adjustment', payload)
      if (updateError) {
        if (newlyCreatedGroupId) await supabase.from('shared_credit_limit_groups').delete().eq('id', newlyCreatedGroupId)
        throw updateError
      }

      if (memberResults.length > 0) { /* autocomplete is not itself an invitation */ }
      handleClose(true); onSuccess()
    } catch (error) {
      alert(safeCaughtErrorMessage(error,'Could not update this account. Check the details and try again.'))
    } finally { setIsSubmitting(false) }
  }

  const inviteMember = async (profile: Profile) => {
    if (!account) return
    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) throw new Error('Not authenticated')
      const { data, error } = await supabase.from('account_members').insert({ account_id:account.id,profile_id:profile.id,invited_by:user.id,status:'PENDING' }).select('id,profile_id,status,invited_by').single()
      if (error) throw error
      setMembers(rows => [...rows,data as Member]); setMemberLabels(map => ({ ...map,[profile.id]:profile.full_name || profile.username || 'RR Capital member' })); setMemberSearch(''); setMemberResults([])
    } catch (error) { alert(safeCaughtErrorMessage(error,'Could not invite this co-owner.')) }
  }

  const removeMember = async (member: Member) => {
    if (!window.confirm('Remove this joint account invitation or access?')) return
    const { error } = await supabase.from('account_members').delete().eq('id',member.id)
    if (error) { alert(safeCaughtErrorMessage(error,'Could not remove this co-owner.')); return }
    setMembers(rows => rows.filter(item => item.id !== member.id))
  }

  const handleDelete = async () => {
    if (!account) return
    setIsSubmitting(true)
    try {
      const { error } = await supabase.from('accounts').delete().eq('id',account.id)
      if (error) throw error
      handleClose(true); onSuccess()
    } catch (error) { alert(safeCaughtErrorMessage(error,'Could not delete this account. Linked financial history is preserved.')); setIsConfirmingDelete(false) }
    finally { setIsSubmitting(false) }
  }

  if (!isOpen || !account) return null
  return <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-3 backdrop-blur-md sm:p-4">
    <div role="dialog" aria-modal="true" aria-labelledby="edit-account-title" className="relative flex max-h-[calc(100dvh-1.5rem)] w-full max-w-xl flex-col overflow-hidden rounded-3xl border border-white/20 bg-[var(--app-panel-strong)] text-[var(--ink)] shadow-2xl">
      <header className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--line)] p-4 sm:p-5"><div className="flex items-center gap-3"><span className="rounded-full bg-[var(--brand-primary)]/15 p-2.5 text-[var(--brand-primary)]"><Pencil className="h-4 w-4" /></span><div><h2 id="edit-account-title" className="font-bold">Edit account</h2><p className="text-xs text-[var(--muted)]">Details, owners, credit pool, and balance</p></div></div><button type="button" onClick={() => handleClose()} aria-label="Close" className="rounded-full p-2 text-[var(--muted)] hover:bg-[var(--surface)]"><X className="h-5 w-5" /></button></header>
      {isConfirmingDelete ? <div className="flex flex-col items-center gap-4 p-6 text-center"><AlertTriangle className="h-10 w-10 text-rose-500" /><h3 className="font-bold">Delete this account?</h3><p className="text-sm text-[var(--muted)]">Accounts with linked financial history cannot be deleted.</p><div className="flex w-full gap-3"><button onClick={() => setIsConfirmingDelete(false)} className="surface-button flex-1 rounded-xl px-4 py-3">Cancel</button><button onClick={() => void handleDelete()} disabled={isSubmitting} className="flex-1 rounded-xl bg-rose-600 px-4 py-3 font-bold text-white">{isSubmitting ? <Loader2 className="mx-auto h-5 w-5 animate-spin" /> : 'Delete account'}</button></div></div> : <form onSubmit={event => void handleUpdate(event)} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 sm:p-5">
        <div className="grid grid-cols-2 gap-2"><Field label="Account name" value={name} onChange={setName} /><Field label="Institution" value={institution} onChange={setInstitution} placeholder="Bank / issuer" /></div>
        <Field label="Last 4 digits (optional)" value={lastFour} onChange={value => setLastFour(value.replace(/\D/g, '').slice(0, 4))} placeholder="1234" />
        <label className="block space-y-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">Account type<select disabled={hasLedgerHistory} value={type} onChange={event => { setType(event.target.value); setCreditGroupId(''); setCreateGroup(false) }} className="block w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 py-2.5 text-sm normal-case text-[var(--ink)] disabled:opacity-60">{Array.from(new Set([account.type,'bank','savings','cash','wallet','credit_card','credit','pay_later'])).map(value => <option key={value} value={value}>{value.replace(/_/g, ' ')}</option>)}</select>{hasLedgerHistory && <span className="block normal-case tracking-normal">Type is locked after transactions to preserve account history.</span>}</label>
        {isCreditType(type) && <div className="grid grid-cols-2 gap-2"><Field label="Card network" value={cardNetwork} onChange={setCardNetwork} placeholder="Visa, RuPay…" /><label className="space-y-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">Credit limit<span className="relative block"><IndianRupee className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2" /><input type="number" min="0" step="0.01" required value={creditLimit} onChange={event => setCreditLimit(event.target.value)} className="w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] py-2.5 pl-7 pr-2 text-sm text-[var(--ink)]" /></span></label></div>}
        {isCreditType(type) && <section className="space-y-2 rounded-xl border border-[var(--line)] p-3"><p className="text-xs font-semibold">Share Credit Limit With Another Card</p><select value={creditGroupId} onChange={event => { setCreditGroupId(event.target.value); setCreateGroup(false); setLinkCreditAccountId('') }} className="w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 py-2.5 text-sm text-[var(--ink)]"><option value="">Individual limit / no pool</option>{creditGroups.map(group => <option key={group.id} value={group.id}>{group.name} · ₹{Number(group.credit_limit).toLocaleString('en-IN')}</option>)}</select><select value={linkCreditAccountId} onChange={event => { setLinkCreditAccountId(event.target.value); if (event.target.value) setCreditGroupId('') }} className="w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 py-2.5 text-sm text-[var(--ink)]"><option value="">Choose another card to create a shared pool</option>{otherCreditCards.map(card => <option key={card.id} value={card.id}>{card.name}{card.credit_limit_group_id ? ' · already in this pool' : ''}</option>)}</select>{linkCreditAccountId && <Field label="New shared pool name" value={newGroupName} onChange={setNewGroupName} placeholder="Household cards" />}<p className="text-[10px] text-[var(--muted)]">Both cards draw from one master limit. Existing transaction history stays intact.</p></section>}
        <div className="grid grid-cols-2 gap-2"><Field label="Statement day" type="number" min="1" max="31" value={statementDay} onChange={setStatementDay} placeholder="1–31" /><Field label="Payment due day" type="number" min="1" max="31" value={dueDay} onChange={setDueDay} placeholder="1–31" /></div>
        {!hasLedgerHistory ? <div className="grid grid-cols-2 gap-2"><Field label={isCreditType(type) ? 'Starting outstanding' : 'Starting balance'} type="number" value={openingBalance} onChange={setOpeningBalance} /><label className="space-y-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">Start tracking from<input type="date" max={toIndiaDateInputValue()} value={openingDate} onChange={event => setOpeningDate(event.target.value)} className="block w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 py-2.5 text-sm text-[var(--ink)]" /></label><span className="col-span-2 text-[10px] normal-case tracking-normal">Changing the balance writes a Balance Adjustment transaction.</span></div> : <label className="space-y-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">Current balance adjustment<input type="number" step="0.01" value={adjustment} onChange={event => setAdjustment(event.target.value)} placeholder="+ to add · − to reduce" className="block w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 py-2.5 text-sm text-[var(--ink)]" /><span className="block normal-case tracking-normal">Saved as a dated ledger transaction; historical entries stay unchanged.</span></label>}
        <label className="block space-y-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">Notes<textarea rows={2} value={notes} onChange={event => setNotes(event.target.value)} className="block w-full resize-none rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 py-2.5 text-sm font-normal normal-case text-[var(--ink)]" /></label>
        <section className="space-y-2 rounded-xl border border-[var(--line)] p-3"><p className="flex items-center gap-2 text-xs font-semibold"><Users className="h-4 w-4 text-[var(--brand-primary)]" />Joint account co-owners</p>{members.map(member => <div key={member.id} className="flex items-center justify-between text-sm"><span>{memberLabels[member.profile_id] || 'RR Capital member'} <small className="text-[var(--muted)]">· {member.status.toLowerCase()}</small></span><button type="button" onClick={() => void removeMember(member)} className="text-xs text-rose-500">Remove</button></div>)}<div className="relative"><Search className="absolute left-3 top-2.5 h-4 w-4 text-[var(--muted)]" /><input value={memberSearch} onChange={event => setMemberSearch(event.target.value)} placeholder="Invite a registered co-owner" className="w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] py-2.5 pl-9 pr-3 text-sm text-[var(--ink)]" />{memberResults.length > 0 && <div className="absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--app-panel-strong)] shadow-xl">{memberResults.map(profile => <button key={profile.id} type="button" onClick={() => void inviteMember(profile)} className="block w-full px-3 py-2 text-left text-sm hover:bg-[var(--surface)]">{profile.full_name || profile.username || 'RR Capital member'} {profile.username ? `@${profile.username}` : ''}</button>)}</div>}</div><p className="text-[10px] text-[var(--muted)]">The other person must accept before this account and its ledger are shared.</p></section>
        <div className="flex flex-col gap-2 border-t border-[var(--line)] pt-3 sm:flex-row"><button type="submit" disabled={isSubmitting} className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--brand-primary)] px-4 py-3 font-bold text-white">{isSubmitting ? <Loader2 className="h-5 w-5 animate-spin" /> : <><CreditCard className="h-4 w-4" />Save account</>}</button><button type="button" onClick={() => setIsConfirmingDelete(true)} className="rounded-xl border border-rose-500/30 px-4 py-3 text-sm font-semibold text-rose-500"><Trash2 className="mr-2 inline h-4 w-4" />Delete</button></div>
      </form>}
    </div>
  </div>
}

function Field({label,value,onChange,type='text',placeholder,min,max}:{label:string;value:string;onChange:(value:string)=>void;type?:string;placeholder?:string;min?:string;max?:string}) { return <label className="min-w-0 space-y-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">{label}<input type={type} min={min} max={max} value={value} onChange={event => onChange(event.target.value)} placeholder={placeholder} className="block w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 py-2.5 text-sm font-normal normal-case tracking-normal text-[var(--ink)]" /></label> }
