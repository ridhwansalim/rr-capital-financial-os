import AppSelect from './ui/AppSelect'
import ModalChangeText from './ui/ModalChangeText'
import {ModalPresence} from './ui/ModalSelectionMotion'
import DateInput from './ui/DateInput'
import LiquidSwitch from './ui/LiquidSwitch'
import RecordRepaymentsModal, { loadSplitRepaymentItems, type RepaymentItem } from './RecordRepaymentsModal'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, Loader2, Plus, Search, Users, IndianRupee, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { safeCaughtErrorMessage } from '../lib/safeErrorMessages'
import { indiaDateInputToIso, isDateBeforeOpeningDate, toIndiaDateInputValue } from '../lib/financeDate'
import { calculateGroupSplit, type SplitMode } from '../lib/groupSplitMath'
import FinancialModal from './ui/FinancialModal'
import LiquidGlassSwitcher from './ui/LiquidGlassSwitcher'
import { liquidGlassItemProps } from './ui/liquidGlassSwitcherItem'
import { useModalBack } from '../lib/useModalBack'
import AddAccountModal from './AddAccountModal'
import type { SplitPrefill } from '../lib/splitPrefill'

type Participant = { key: string; id?: string; name: string; kind: 'profile' | 'contact' | 'new'; amount: string; percentage: string }
type Account = { id: string; name: string; type: string; opening_date: string; balance: number }
type SavedGroup = { id: string; name: string }
type FundingRow = { key: string; accountId: string; amount: string }

export default function SplitExpenseModal({ isOpen, onClose, onSuccess, initial = null }: { isOpen: boolean; onClose: () => void; onSuccess: () => void; initial?: SplitPrefill | null }) {
  const [total, setTotal] = useState('')
  const [description, setDescription] = useState('')
  const [date, setDate] = useState(() => toIndiaDateInputValue())
  const [accounts, setAccounts] = useState<Account[]>([])
  const [accountId, setAccountId] = useState('')
  const [splitAccounts, setSplitAccounts] = useState(false)
  const [fundingRows, setFundingRows] = useState<FundingRow[]>([])
  const [fundingCreateKey, setFundingCreateKey] = useState<string | null>(null)
  const [isAddingAccount, setIsAddingAccount] = useState(false)
  const [repayment, setRepayment] = useState<{ items: RepaymentItem[]; defaultAccountId: string } | null>(null)
  const [participants, setParticipants] = useState<Participant[]>([])
  const [includeSelf, setIncludeSelf] = useState(true)
  const [mode, setMode] = useState<SplitMode>('equal')
  const [selfAmount, setSelfAmount] = useState('')
  const [selfPercentage, setSelfPercentage] = useState('')
  const [groups, setGroups] = useState<SavedGroup[]>([])
  const [groupId, setGroupId] = useState('')
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<{ id: string; name: string; kind: 'profile' | 'contact' }[]>([])
  const [searching, setSearching] = useState(false)
  const [loading, setLoading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const requestId = useRef<string | null>(null)
  const requestFingerprint = useRef('')

  const reset = useCallback(() => {
    setTotal(''); setDescription(''); setDate(toIndiaDateInputValue()); setParticipants([])
    setIncludeSelf(true); setMode('equal'); setSelfAmount(''); setSelfPercentage('')
    setQuery(''); setResults([]); setError(''); setGroupId(''); setAccountId('')
    setSplitAccounts(false); setFundingRows([]); setFundingCreateKey(null); setRepayment(null)
    requestId.current = null; requestFingerprint.current = ''
  }, [])
  const isDirty = Boolean(total || description || participants.length || date !== toIndiaDateInputValue())
  useModalBack(isOpen, () => { reset(); onClose() }, isDirty, 'Discard this split expense?')

  const refreshAccounts = useCallback(async (previousIds: Set<string>): Promise<string | null> => {
    const [{ data: acc, error: accError }, { data: balances, error: balError }] = await Promise.all([
      supabase.from('accounts').select('id,name,type,opening_date').order('name'),
      supabase.from('account_balances').select('id,balance'),
    ])
    if (accError || balError) { setError('Accounts could not be loaded. Try closing and reopening this form.'); return null }
    const balanceMap = new Map((balances || []).map(row => [row.id, Number(row.balance)]))
    const available = (acc || []).map(row => ({ ...row, opening_date: row.opening_date || '1900-01-01', balance: balanceMap.get(row.id) ?? 0 }))
    setAccounts(available)
    const created = available.find(account => !previousIds.has(account.id))
    if (created) setAccountId(created.id)
    else setAccountId(current => current || available[0]?.id || '')
    return created?.id ?? null
  }, [])

  useEffect(() => {
    if (!isOpen) return
    let cancelled = false
    setLoading(true)
    void (async () => {
      const [{ data: acc, error: accError }, { data: balances, error: balError }, { data: savedGroups }] = await Promise.all([
        supabase.from('accounts').select('id,name,type,opening_date').order('name'),
        supabase.from('account_balances').select('id,balance'),
        supabase.from('split_groups').select('id,name').order('name'),
      ])
      if (cancelled) return
      if (accError || balError) setError('Accounts could not be loaded. Try closing and reopening this form.')
      const balanceMap = new Map((balances || []).map(row => [row.id, Number(row.balance)]))
      const available = (acc || []).map(row => ({ ...row, opening_date: row.opening_date || '1900-01-01', balance: balanceMap.get(row.id) ?? 0 }))
      setAccounts(available)
      setAccountId(current => current || available[0]?.id || '')
      setGroups((savedGroups || []) as SavedGroup[])
      setLoading(false)
    })()
    return () => { cancelled = true }
  }, [isOpen])

  // Reopens a split that was voided for editing, with its original details filled in.
  useEffect(() => {
    if (!isOpen || !initial) return
    const sharesTotal = initial.participants.reduce((sum, person) => sum + person.amount, 0)
    setTotal(String(initial.total))
    setDescription(initial.description)
    setDate(initial.date)
    setMode('exact')
    setIncludeSelf(true)
    setSelfAmount(String(Math.round((initial.total - sharesTotal) * 100) / 100))
    setParticipants(initial.participants.map(person => ({ key: `${person.kind}:${person.id}`, id: person.id, name: person.name, kind: person.kind, amount: String(person.amount), percentage: '' })))
    if (initial.funding && initial.funding.length >= 2) {
      setSplitAccounts(true)
      setFundingRows(initial.funding.map(line => ({ key: crypto.randomUUID(), accountId: line.accountId, amount: String(line.amount) })))
    } else if (initial.accountId) {
      setAccountId(initial.accountId)
    }
  }, [isOpen, initial])

  useEffect(() => {
    const term = query.trim()
    if (!isOpen || term.length < 2) { setResults([]); return }
    let cancelled = false
    const timer = window.setTimeout(async () => {
      setSearching(true)
      const [{ data: profileData }, { data: contactData }] = await Promise.all([
        supabase.rpc('search_users', { search_term: term }),
        supabase.from('contacts').select('id,name').ilike('name', `%${term}%`).order('name').limit(8),
      ])
      if (!cancelled) {
        const { data: { user } } = await supabase.auth.getUser()
        const next = [
          ...(contactData || []).map(item => ({ id: item.id, name: item.name, kind: 'contact' as const })),
          ...((profileData || []) as { id: string; full_name?: string | null; username?: string | null }[])
            .filter(item => item.id !== user?.id)
            .map(item => ({ id: item.id, name: item.full_name || item.username || 'Registered user', kind: 'profile' as const })),
        ]
        setResults(next.filter((item, index) => next.findIndex(other => other.kind === item.kind && other.id === item.id) === index))
      }
      setSearching(false)
    }, 300)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [isOpen, query])

  const addParticipant = (participant: Omit<Participant, 'key' | 'amount' | 'percentage'>) => {
    const key = `${participant.kind}:${participant.id || participant.name.toLocaleLowerCase()}`
    setParticipants(current => current.some(item => item.key === key) ? current : [...current, { ...participant, key, amount: '', percentage: '' }])
    setGroupId(''); setQuery(''); setResults([]); setError('')
  }

  const loadGroup = async (id: string) => {
    setGroupId(id)
    if (!id) return
    const { data, error: groupError } = await supabase.from('split_group_members').select('profile_id,shadow_contact_id').eq('group_id', id)
    if (groupError) { setError('That saved group could not be loaded.'); return }
    const profileIds = (data || []).flatMap(item => item.profile_id ? [item.profile_id] : [])
    const contactIds = (data || []).flatMap(item => item.shadow_contact_id ? [item.shadow_contact_id] : [])
    const [{ data: profiles }, { data: contacts }] = await Promise.all([
      profileIds.length ? supabase.rpc('profile_labels', { p_profile_ids: profileIds }) : Promise.resolve({ data: [] }),
      contactIds.length ? supabase.from('contacts').select('id,name').in('id', contactIds) : Promise.resolve({ data: [] }),
    ])
    const members: Participant[] = []
    for (const item of data || []) {
      if (item.profile_id) {
        const profile = (profiles || []).find((row: { id: string; full_name?: string | null; username?: string | null }) => row.id === item.profile_id)
        members.push({ key: `profile:${item.profile_id}`, id: item.profile_id, name: profile?.full_name || profile?.username || 'Registered user', kind: 'profile', amount: '', percentage: '' })
        continue
      }
      const contact = (contacts || []).find(row => row.id === item.shadow_contact_id)
      if (contact) members.push({ key: `contact:${contact.id}`, id: contact.id, name: contact.name, kind: 'contact', amount: '', percentage: '' })
    }
    setParticipants(members)
  }

  const calculation = useMemo(() => calculateGroupSplit(
    total,
    participants.map(item => ({ key: item.key, amount: item.amount, percentage: item.percentage })),
    includeSelf,
    mode,
    mode === 'exact' ? selfAmount : selfPercentage
  ), [total, participants, includeSelf, mode, selfAmount, selfPercentage])
  const handleClose = (discard = false) => {
    if (!discard && isDirty && !window.confirm('Discard this split expense?')) return
    reset(); onClose()
  }

  const fundingCents = fundingRows.reduce((sum, row) => sum + Math.round((Number(row.amount) || 0) * 100), 0)
  const remainingCents = calculation.totalCents - fundingCents

  const setSplitAccountsOn = (next: boolean) => {
    setSplitAccounts(next)
    setError('')
    if (next) {
      setFundingRows(current => current.length ? current : [
        { key: crypto.randomUUID(), accountId, amount: '' },
        { key: crypto.randomUUID(), accountId: '', amount: '' },
      ])
    }
  }
  const updateFundingRow = (key: string, patch: Partial<FundingRow>) => {
    setError('')
    setFundingRows(current => current.map(row => row.key === key ? { ...row, ...patch } : row))
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setError('')
    const fundingPlan: { account_id: string; amount: number; opening_date: string; name: string }[] = []
    if (splitAccounts) {
      if (fundingRows.length < 2) { setError('Add at least two accounts to split the payment.'); return }
      const ids = fundingRows.map(row => row.accountId)
      if (ids.some(id => !id) || new Set(ids).size !== ids.length) { setError('Choose a different account on each line.'); return }
      for (const row of fundingRows) {
        const cents = Math.round((Number(row.amount) || 0) * 100)
        const account = accounts.find(item => item.id === row.accountId)
        if (!account || cents <= 0) { setError('Enter an amount for each paying account.'); return }
        if (isDateBeforeOpeningDate(date, account.opening_date)) { setError(`${account.name} started on ${account.opening_date}; choose that date or later.`); return }
        fundingPlan.push({ account_id: account.id, amount: cents / 100, opening_date: account.opening_date, name: account.name })
      }
      if (remainingCents !== 0) {
        setError(remainingCents > 0
          ? `Allocate the remaining ₹${(remainingCents / 100).toFixed(2)} to an account.`
          : `The accounts add up to ₹${(fundingCents / 100).toFixed(2)}, more than the bill.`)
        return
      }
    } else {
      const account = accounts.find(item => item.id === accountId)
      if (!account) { setError('Choose the account that paid the full bill.'); return }
      if (isDateBeforeOpeningDate(date, account.opening_date)) { setError(`${account.name} started on ${account.opening_date}; choose that date or later.`); return }
    }
    if (!calculation.valid) { setError(calculation.error || 'Check the split amounts.'); return }
    setSubmitting(true)
    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) throw new Error('Authentication missing')
      const splitRows = participants.map((participant, index) => ({
        profile_id: participant.kind === 'profile' ? participant.id : null,
        shadow_contact_id: participant.kind === 'contact' ? participant.id : null,
        new_shadow_contact_name: participant.kind === 'new' ? participant.name : null,
        amount: calculation.allocations[index].amountCents / 100,
      }))
      const shared = {
        p_description: description.trim(),
        p_group_id: groupId || null,
        p_splits: splitRows,
        p_transaction_date: indiaDateInputToIso(date),
      }
      const fingerprint = JSON.stringify({ splitAccounts, funding: fundingPlan.map(({ account_id, amount }) => ({ account_id, amount })), accountId, total: calculation.totalCents, ...shared })
      if (!requestId.current || requestFingerprint.current !== fingerprint) {
        requestId.current = crypto.randomUUID()
        requestFingerprint.current = fingerprint
      }
      const { data: transactionId, error: rpcError } = splitAccounts
        ? await supabase.rpc('process_group_split_funded', {
            p_request_id: requestId.current,
            p_funding: fundingPlan.map(({ account_id, amount }) => ({ account_id, amount })),
            p_total_bill: calculation.totalCents / 100,
            ...shared,
          } as never)
        : await supabase.rpc('process_group_split', {
            p_request_id: requestId.current,
            p_owner_id: user.id,
            p_account_id: accountId,
            p_total_bill: calculation.totalCents / 100,
            ...shared,
          } as never)
      if (rpcError) throw rpcError
      requestId.current = null
      requestFingerprint.current = ''
      onSuccess()
      const defaultAccountId = splitAccounts ? fundingRows[0]?.accountId || '' : accountId
      try {
        const items = await loadSplitRepaymentItems(String(transactionId))
        if (items.length) { setRepayment({ items, defaultAccountId }); return }
      } catch {
        // The split is saved; repayments can still be recorded later from Debts.
      }
      handleClose(true)
    } catch (submitError) {
      setError(safeCaughtErrorMessage(submitError, 'Could not save the split expense. Check the details and retry.'))
    } finally { setSubmitting(false) }
  }

  const saveGroup = async () => {
    const name = window.prompt('Name this participant group')?.trim()
    if (!name) return
    const members = participants.filter(item => item.kind !== 'new').map(item => ({
      profile_id: item.kind === 'profile' ? item.id : null,
      shadow_contact_id: item.kind === 'contact' ? item.id : null,
    }))
    if (members.length !== participants.length || !members.length) { setError('Save a group after selecting registered users and saved contacts.'); return }
    const { data, error: saveError } = await supabase.rpc('save_split_group', { p_name: name, p_members: members } as never)
    if (saveError) { setError(safeCaughtErrorMessage(saveError, 'Could not save this group.')); return }
    setGroups(current => [...current, { id: data as string, name }].sort((a, b) => a.name.localeCompare(b.name)))
    setGroupId(data as string)
  }

  if (!isOpen) return null
  if (repayment) {
    return <RecordRepaymentsModal
      isOpen
      title="Record repayments"
      eyebrow="Split bill saved"
      description="Mark anyone who has already paid you, and choose the account each payment went into. Skip this to record them later from Debts."
      items={repayment.items}
      defaultAccountId={repayment.defaultAccountId}
      onClose={() => { setRepayment(null); handleClose(true) }}
      onRecorded={() => { onSuccess(); setRepayment(null); handleClose(true) }}
    />
  }
  const totalLabel = calculation.totalCents / 100
  const money = (cents: number) => `₹${(cents / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`
  const accountOptions = accounts.map(account => <option key={account.id} value={account.id} className="text-slate-900">{account.name} &middot; {account.type} &middot; &#8377;{account.balance.toLocaleString('en-IN')}</option>)

  return (
    <FinancialModal title="Split a Bill" eyebrow="Shared expenses" onClose={() => handleClose()} closeLabel="Close split bill" busy={submitting} className="financial-modal--split" motionKey={`${mode}:${includeSelf}:${splitAccounts}:${participants.map(person=>person.key).join(',')}`}>
        <form onSubmit={handleSubmit} className="fm-form"><div className="fm-body">
          <LiquidGlassSwitcher activeKey={mode} label="Split calculation mode" className="app-modal-liquid-switcher app-split-mode-switcher w-full shrink-0">
            {([{ key: 'equal', label: 'Equal' }, { key: 'exact', label: 'Exact' }, { key: 'percentage', label: 'Percent' }] as const).map(item => <button key={item.key} type="button" onClick={() => setMode(item.key)} {...liquidGlassItemProps(item.key, mode === item.key, 'flex-1 justify-center whitespace-nowrap px-3 text-center text-xs font-semibold')}>{item.label}</button>)}
          </LiquidGlassSwitcher>
          <div className="fm-money-date">
            <div className="fm-money">
              <label htmlFor="split-bill-amount">Total bill</label>
              <div className="flex min-w-0 items-center justify-center text-4xl font-black">
                <IndianRupee className="w-8 h-8 shrink-0 text-white/50 mr-1" />
                <input id="split-bill-amount" aria-label="Total bill amount" type="number" min="0.01" step="0.01" value={total} onChange={event => setTotal(event.target.value)} className="min-w-0 bg-transparent border-none outline-none text-center w-full max-w-[200px] placeholder:text-white/20 appearance-none text-white" placeholder="0.00" required disabled={submitting} />
              </div>
            </div>
            <div className="fm-date">
              <label htmlFor="split-paid-on" className="text-xs font-semibold tracking-wide text-white/50 uppercase">Paid on</label>
              <DateInput id="split-paid-on" type="date" aria-label="Paid on" max={toIndiaDateInputValue()} value={date} onChange={event => setDate(event.target.value)} className="w-full color-scheme-dark bg-black/20 border border-white/10 rounded-xl px-4 py-3 text-white outline-none focus:border-indigo-500/50" required disabled={submitting} />
            </div>
          </div>
          <div className="fm-grid">
            <label className="fm-field"><span>Description</span><input aria-label="Bill description" value={description} onChange={event => setDescription(event.target.value)} placeholder="Dinner at Paragon" maxLength={240} className="min-w-0 rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-sm text-white outline-none placeholder:text-white/35 focus:border-emerald-400/60" required /></label>
            {!splitAccounts && <label className="fm-field"><span>Paid from</span><span className="block min-w-0"><AppSelect aria-label="Account that paid for the bill" value={accountId} onChange={event => { if (event.target.value === 'NEW') { setFundingCreateKey(null); setIsAddingAccount(true); return } setAccountId(event.target.value) }} disabled={loading} className="min-w-0 w-full bg-black/20 border border-white/10 rounded-xl px-4 py-3 text-white outline-none focus:border-indigo-500/50 transition-colors appearance-none"><option value="" disabled>{loading ? 'Loading accounts...' : 'Paying account'}</option>{accountOptions}<option value="NEW" className="font-bold text-indigo-400">+ Create New Account</option></AppSelect></span></label>}
          </div>
          <div className="flex min-h-9 items-center justify-between gap-2 text-xs text-slate-300">
            <span>Paid from more than one account</span>
            <LiquidSwitch size="sm" label="Split the payment across accounts" checked={splitAccounts} disabled={submitting || loading} onCheckedChange={setSplitAccountsOn} />
          </div>
          {splitAccounts && <div className="fm-funding space-y-2 rounded-xl border border-white/5 bg-black/10 p-3">
            <div className="flex items-center justify-between text-xs"><span className="font-semibold text-slate-300">Paying accounts</span><span className={remainingCents === 0 ? 'text-emerald-300' : 'text-amber-300'}>{remainingCents === 0 ? 'Fully allocated' : remainingCents > 0 ? `₹${(remainingCents / 100).toFixed(2)} left to allocate` : `₹${(-remainingCents / 100).toFixed(2)} over the bill`}</span></div>
            {fundingRows.map(row => <div key={row.key} className="grid grid-cols-[minmax(0,1fr)_96px_28px] items-center gap-1">
              <AppSelect aria-label="Paying account" value={row.accountId} onChange={event => { if (event.target.value === 'NEW') { setFundingCreateKey(row.key); setIsAddingAccount(true); return } updateFundingRow(row.key, { accountId: event.target.value }) }} disabled={submitting || loading} className="min-w-0 w-full rounded-lg border border-white/10 bg-black/30 px-2 py-2 text-sm text-white outline-none">
                <option value="" disabled>Choose account</option>{accountOptions}<option value="NEW" className="font-bold text-indigo-400">+ Create New Account</option>
              </AppSelect>
              <input aria-label="Amount from this account" type="number" min="0.01" step="0.01" value={row.amount} onChange={event => updateFundingRow(row.key, { amount: event.target.value })} placeholder="₹ amount" disabled={submitting} className="min-w-0 rounded-lg border border-white/10 bg-black/30 px-2 py-2 text-xs text-white" />
              <button type="button" aria-label="Remove paying account" disabled={fundingRows.length <= 2 || submitting} onClick={() => setFundingRows(current => current.filter(item => item.key !== row.key))} className="rounded-full p-1 text-slate-400 hover:bg-white/10 hover:text-white disabled:opacity-30"><X className="h-3.5 w-3.5" /></button>
            </div>)}
            <button type="button" disabled={fundingRows.length >= 10 || submitting} onClick={() => setFundingRows(current => [...current, { key: crypto.randomUUID(), accountId: '', amount: '' }])} className="inline-flex items-center gap-1 text-xs text-emerald-300 disabled:opacity-40"><Plus className="h-3.5 w-3.5" />Add another account</button>
          </div>}
          {groups.length > 0 && <label className="flex min-h-9 items-center gap-2 text-xs text-slate-300"><span className="shrink-0">Saved group</span><AppSelect value={groupId} onChange={event => void loadGroup(event.target.value)} className="min-w-0 flex-1 rounded-lg border border-white/10 bg-slate-950 px-3 py-1.5 text-white"><option value="">No saved group</option>{groups.map(group => <option key={group.id} value={group.id} className="text-slate-900">{group.name}</option>)}</AppSelect></label>}
          <div className="relative">
            <Search className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
            <input aria-label="Search participants" value={query} onChange={event => setQuery(event.target.value)} placeholder="Find people or contacts..." className="w-full rounded-xl border border-white/10 bg-black/20 py-2 pl-9 pr-3 text-sm text-white outline-none placeholder:text-white/35 focus:border-emerald-400/60" />
            {(results.length > 0 || searching || (query.trim().length >= 2 && !searching)) && <div className="rr-menu-surface fm-search-results absolute left-0 right-0 top-[calc(100%+4px)] z-20 max-h-40 overflow-y-auto rounded-xl border border-white/10 bg-slate-900 shadow-xl">{searching && <p className="p-3 text-xs text-slate-400">Searching...</p>}{results.map(item => <button type="button" key={`${item.kind}:${item.id}`} onClick={() => addParticipant({ id: item.id, name: item.name, kind: item.kind })} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-white/10"><span className="rounded-full bg-white/10 p-1.5"><Users className="h-3.5 w-3.5" /></span><span className="flex-1">{item.name}</span><span className="text-[10px] text-slate-400">{item.kind === 'profile' ? 'RR Capital user' : 'Contact'}</span></button>)}{query.trim().length >= 2 && !results.some(item => item.name.toLowerCase() === query.trim().toLowerCase()) && <button type="button" onClick={() => addParticipant({ name: query.trim(), kind: 'new' })} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-emerald-300 hover:bg-white/10"><Plus className="h-4 w-4" />Add &quot;{query.trim()}&quot; as a shadow contact</button>}</div>}
          </div>
          <div className="fm-split-people text-xs"><span className="font-semibold text-slate-300">Participants ({participants.length})</span><div className="flex gap-2"><button type="button" onClick={() => void saveGroup()} disabled={!participants.length} className="text-emerald-300 disabled:opacity-40">Save as group</button><label className="flex items-center gap-1.5 text-slate-300"><input type="checkbox" checked={includeSelf} onChange={event => setIncludeSelf(event.target.checked)} />Include me</label></div></div>
          <div className="fm-participants space-y-2 rounded-xl border border-white/5 bg-black/10 p-3">
            {participants.map((participant, index) => <div key={participant.key} data-fm-motion={participant.key} className="grid grid-cols-[minmax(0,1fr)_84px_28px] items-center gap-1">
              <span className="min-w-0 truncate text-xs text-slate-200">{participant.name}<span className="ml-1 text-[10px] text-slate-500">{participant.kind === 'profile' ? 'registered' : participant.kind === 'new' ? 'new contact' : 'contact'}</span></span>
              <div className="fm-selection-slot">
                <ModalPresence show={mode === 'equal'} axis="opacity" enterDelay={200}><span className="block text-right text-xs tabular-nums text-slate-300">{calculation.allocations[index] ? money(calculation.allocations[index].amountCents) : '—'}</span></ModalPresence>
                {(['exact','percentage'] as const).map(kind=><ModalPresence key={kind} show={mode === kind} axis="opacity" enterDelay={200}><input aria-label={`${participant.name} ${kind === 'exact' ? 'share amount' : 'share percentage'}`} type="number" min="0" step="0.01" value={kind === 'exact' ? participant.amount : participant.percentage} onChange={event => setParticipants(current => current.map((item,i)=>i === index ? {...item,[kind === 'exact' ? 'amount' : 'percentage']:event.target.value} : item))} placeholder={kind === 'exact' ? '₹ amount' : '%'} className="min-w-0 rounded-lg border border-white/10 bg-black/30 px-2 py-1 text-xs text-white" /></ModalPresence>)}
              </div>
              <button type="button" aria-label={`Remove ${participant.name}`} onClick={() => { setParticipants(current => current.filter(item => item.key !== participant.key)); setGroupId('') }} className="rounded-full p-1 text-slate-400 hover:bg-white/10 hover:text-white"><X className="h-3.5 w-3.5" /></button>
            </div>)}
            {!participants.length && <p className="px-1 py-2 text-center text-xs text-slate-500">Add people or contacts to divide the bill.</p>}
          </div>
          <ModalPresence className="fm-self-share-presence" show={includeSelf && mode !== 'equal'}><div className="grid grid-cols-[1fr_110px] items-center gap-2 text-xs text-slate-300"><span>Your share</span><div className="fm-selection-slot">
            {(['exact','percentage'] as const).map(kind=><ModalPresence key={kind} show={mode === kind} axis="opacity" enterDelay={200}><input aria-label={kind === 'exact' ? 'Your share amount' : 'Your share percentage'} type="number" min="0" step="0.01" value={kind === 'exact' ? selfAmount : selfPercentage} onChange={event => kind === 'exact' ? setSelfAmount(event.target.value) : setSelfPercentage(event.target.value)} placeholder={kind === 'exact' ? '₹ amount' : '%'} className="rounded-lg border border-white/10 bg-black/30 px-2 py-1.5 text-sm text-white" /></ModalPresence>)}
          </div></div></ModalPresence>
          <div data-fm-motion="split-summary" className="flex items-center justify-between rounded-xl bg-white/5 px-3 py-1.5 text-xs"><span className="text-slate-400">Your share: <ModalChangeText text={includeSelf ? money(calculation.ownerShareCents) : '₹0.00'} selectionKey={`${mode}:${includeSelf}`}/></span><span className="font-semibold text-slate-200">Bill {money(Math.round(totalLabel * 100))}</span></div>
          {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
          {!calculation.valid && participants.length > 0 && (mode !== 'equal' || total) && <p className="text-[11px] text-amber-300">{calculation.error}</p>}
          </div><footer className="fm-footer">
            <button type="button" onClick={() => handleClose()} className="h-10 flex-1 rounded-xl border border-white/15 px-3 text-sm font-semibold text-slate-200 hover:bg-white/5">Cancel</button>
            <button type="submit" disabled={submitting || loading || !calculation.valid || (!splitAccounts && (!accounts.length || !accountId)) || (splitAccounts && remainingCents !== 0) || !description.trim()} className="h-10 flex-1 rounded-xl bg-emerald-500 px-3 text-sm font-bold text-white hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40">{submitting ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : <><Check className="mr-1 inline h-4 w-4" />Record Split</>}</button>
          </footer>
        </form>
    {isAddingAccount && <AddAccountModal isOpen zIndex={215} onClose={() => { setIsAddingAccount(false); setFundingCreateKey(null) }} onSuccess={() => {
      const key = fundingCreateKey
      setIsAddingAccount(false)
      setFundingCreateKey(null)
      void refreshAccounts(new Set(accounts.map(account => account.id))).then(createdId => {
        if (key && createdId) updateFundingRow(key, { accountId: createdId })
      })
    }} />}
    </FinancialModal>
  )
}
