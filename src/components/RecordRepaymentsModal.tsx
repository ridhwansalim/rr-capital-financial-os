import AppSelect from './ui/AppSelect'
import DateInput from './ui/DateInput'
import FinancialModal from './ui/FinancialModal'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Loader2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { safeCaughtErrorMessage } from '../lib/safeErrorMessages'
import { indiaDateInputToIso, isDateBeforeOpeningDate, toIndiaDateInputValue } from '../lib/financeDate'

export type RepaymentItem = {
  obligationId: string
  personName: string
  description: string
  outstanding: number
  payable: boolean
  note?: string
}

type Account = { id: string; name: string; type: string; opening_date: string; balance: number }
type Row = { included: boolean; amount: string; accountId: string }

const money = (value: number) => `₹${value.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

// Loads the people who owe money on one split bill, so each can be marked as repaid right away.
export async function loadSplitRepaymentItems(transactionId: string): Promise<RepaymentItem[]> {
  const { data: obligations, error } = await supabase
    .from('obligations')
    .select('id, amount, status, shadow_contact_id, debtor_profile_id, reason, description, created_at')
    .eq('related_transaction_id', transactionId)
    .eq('is_split_share', true)
    .order('created_at')
  if (error) throw error
  const rows = obligations || []
  const contactIds = rows.flatMap(row => row.shadow_contact_id ? [row.shadow_contact_id] : [])
  const profileIds = rows.flatMap(row => !row.shadow_contact_id && row.debtor_profile_id ? [row.debtor_profile_id] : [])
  const [{ data: contacts }, { data: profiles }] = await Promise.all([
    contactIds.length ? supabase.from('contacts').select('id,name').in('id', contactIds) : Promise.resolve({ data: [] as { id: string; name: string }[] }),
    profileIds.length ? supabase.rpc('profile_labels', { p_profile_ids: profileIds }) : Promise.resolve({ data: [] as { id: string; full_name?: string | null; username?: string | null }[] }),
  ])
  return rows.map(row => {
    const contact = row.shadow_contact_id ? (contacts || []).find(item => item.id === row.shadow_contact_id) : undefined
    const profile = !row.shadow_contact_id ? (profiles || []).find((item: { id: string }) => item.id === row.debtor_profile_id) as { full_name?: string | null; username?: string | null } | undefined : undefined
    const payable = row.status === 'ACCEPTED'
    return {
      obligationId: row.id,
      personName: contact?.name || profile?.full_name || profile?.username || 'Registered user',
      description: row.reason || row.description || 'Split bill share',
      outstanding: Number(row.amount) || 0,
      payable,
      note: payable ? undefined : 'Waiting for them to accept the share',
    }
  })
}

export default function RecordRepaymentsModal({ isOpen, title, eyebrow, description, items, defaultAccountId, onClose, onRecorded }: {
  isOpen: boolean
  title: string
  eyebrow: string
  description?: string
  items: RepaymentItem[]
  defaultAccountId?: string
  onClose: () => void
  onRecorded: () => void
}) {
  const [accounts, setAccounts] = useState<Account[]>([])
  const [loading, setLoading] = useState(false)
  const [rows, setRows] = useState<Record<string, Row>>({})
  const [date, setDate] = useState(() => toIndiaDateInputValue())
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const requestId = useRef<string | null>(null)
  const requestFingerprint = useRef('')

  useEffect(() => {
    if (!isOpen) return
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      const [{ data: acc, error: accError }, { data: balances, error: balError }] = await Promise.all([
        supabase.from('accounts').select('id,name,type,opening_date').order('name'),
        supabase.from('account_balances').select('id,balance'),
      ])
      if (cancelled) return
      if (accError || balError) {
        setError('Accounts could not be loaded. Close and reopen this form.')
      } else {
        const balanceMap = new Map((balances || []).map(row => [row.id, Number(row.balance)]))
        setAccounts((acc || []).map(row => ({ ...row, opening_date: row.opening_date || '1900-01-01', balance: balanceMap.get(row.id) ?? 0 })))
      }
      setLoading(false)
    })()
    return () => { cancelled = true }
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return
    setRows(Object.fromEntries(items.map(item => [item.obligationId, { included: item.payable, amount: item.payable ? String(item.outstanding) : '', accountId: '' }])))
    setDate(toIndiaDateInputValue())
    setError('')
    requestId.current = null
    requestFingerprint.current = ''
  }, [isOpen, items])

  if (!isOpen) return null

  const accountFor = (row: Row) => row.accountId || defaultAccountId || accounts[0]?.id || ''
  const updateRow = (obligationId: string, patch: Partial<Row>) => {
    setError('')
    setRows(current => ({ ...current, [obligationId]: { ...current[obligationId], ...patch } }))
  }
  const lines = items.flatMap(item => {
    const row = rows[item.obligationId]
    if (!row?.included) return []
    return [{ item, amount: Number(row.amount), account: accounts.find(account => account.id === accountFor(row)) }]
  })
  const totalAmount = lines.reduce((sum, line) => sum + (Number.isFinite(line.amount) ? line.amount : 0), 0)

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    if (!lines.length) { setError('Choose at least one payment to record.'); return }
    if (date > toIndiaDateInputValue()) { setError('The date cannot be in the future.'); return }
    for (const line of lines) {
      if (!Number.isFinite(line.amount) || line.amount <= 0) { setError(`Enter a valid amount for ${line.item.personName}.`); return }
      if (line.amount > line.item.outstanding + 0.001) { setError(`${line.item.personName} owes ${money(line.item.outstanding)} on this entry.`); return }
      if (!line.account) { setError(`Choose the account for ${line.item.personName}.`); return }
      if (isDateBeforeOpeningDate(date, line.account.opening_date)) {
        setError(`${line.account.name} started on ${line.account.opening_date}; choose that date or later.`)
        return
      }
    }
    const allocations = lines.map(line => ({
      obligation_id: line.item.obligationId,
      account_id: line.account?.id,
      amount: Math.round(line.amount * 100) / 100,
    }))
    const fingerprint = JSON.stringify({ date, allocations })
    if (!requestId.current || requestFingerprint.current !== fingerprint) {
      requestId.current = crypto.randomUUID()
      requestFingerprint.current = fingerprint
    }
    setSubmitting(true)
    try {
      const { error: rpcError } = await supabase.rpc('record_obligation_repayments', {
        p_request_id: requestId.current,
        p_transaction_date: indiaDateInputToIso(date),
        p_allocations: allocations,
      } as never)
      if (rpcError) throw rpcError
      requestId.current = null
      onRecorded()
    } catch (submitError) {
      setError(safeCaughtErrorMessage(submitError, 'The repayments could not be recorded. Check the details and retry.'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <FinancialModal title={title} eyebrow={eyebrow} description={description} onClose={onClose} closeLabel="Close repayments" busy={submitting} className="financial-modal--split">
      <form onSubmit={handleSubmit} className="fm-form"><div className="fm-body">
        <div className="fm-date">
          <label htmlFor="repayment-date" className="text-xs font-semibold tracking-wide text-white/50 uppercase">Received on</label>
          <DateInput id="repayment-date" type="date" aria-label="Received on" max={toIndiaDateInputValue()} value={date} onChange={event => { setDate(event.target.value); requestId.current = null; setError('') }} className="w-full color-scheme-dark bg-black/20 border border-white/10 rounded-xl px-4 py-3 text-white outline-none focus:border-indigo-500/50" required disabled={submitting} />
        </div>
        <div className="space-y-2">
          {items.map(item => {
            const row = rows[item.obligationId] || { included: false, amount: '', accountId: '' }
            return <div key={item.obligationId} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-2 rounded-xl border border-white/10 bg-black/10 p-3">
              <input type="checkbox" aria-label={`Record payment from ${item.personName}`} checked={row.included} disabled={!item.payable || submitting} onChange={event => updateRow(item.obligationId, { included: event.target.checked })} className="mt-1" />
              <div className="min-w-0 space-y-2">
                <div className="flex min-w-0 items-baseline justify-between gap-2">
                  <span className="min-w-0 truncate text-sm text-white">{item.personName}</span>
                  <span className="shrink-0 text-xs text-slate-400">owes {money(item.outstanding)}</span>
                </div>
                <p className="truncate text-[11px] text-slate-500">{item.description}{item.note ? ` · ${item.note}` : ''}</p>
                {row.included && <div className="grid grid-cols-[minmax(0,5rem)_minmax(0,1fr)] gap-2">
                  <input aria-label={`Amount received from ${item.personName}`} type="number" min="0.01" step="0.01" max={item.outstanding} value={row.amount} onChange={event => updateRow(item.obligationId, { amount: event.target.value })} disabled={submitting} className="min-w-0 rounded-lg border border-white/10 bg-black/30 px-2 py-2 text-sm text-white" />
                  <AppSelect aria-label={`Account that received ${item.personName}'s payment`} value={accountFor(row)} onChange={event => updateRow(item.obligationId, { accountId: event.target.value })} disabled={submitting || loading || !accounts.length} className="min-w-0 w-full rounded-lg border border-white/10 bg-black/30 px-2 py-2 text-sm text-white">
                    {accounts.map(account => <option key={account.id} value={account.id} className="text-slate-900">{account.name} &middot; {account.type}</option>)}
                  </AppSelect>
                </div>}
              </div>
            </div>
          })}
        </div>
        {lines.length > 0 && <p className="text-xs text-slate-300">{lines.length} {lines.length === 1 ? 'payment' : 'payments'} totalling {money(totalAmount)}</p>}
        {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
      </div>
      <footer className="fm-footer">
        <button type="button" onClick={onClose} disabled={submitting} className="h-10 flex-1 rounded-xl border border-white/15 px-3 text-sm font-semibold text-slate-200 hover:bg-white/5">Skip for now</button>
        <button type="submit" disabled={submitting || loading || !lines.length} className="h-10 flex-1 rounded-xl bg-emerald-500 px-3 text-sm font-bold text-white hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40">{submitting ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : 'Record payments'}</button>
      </footer>
      </form>
    </FinancialModal>
  )
}
