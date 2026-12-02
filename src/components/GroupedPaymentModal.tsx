import AppSelect from './ui/AppSelect'
import DateInput from './ui/DateInput'
import { useEffect, useRef, useState } from 'react'
import { Loader2, Plus, X, IndianRupee } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { safeCaughtErrorMessage } from '../lib/safeErrorMessages'
import { indiaDateInputToIso, toIndiaDateInputValue } from '../lib/financeDate'
import FinancialModal from './ui/FinancialModal'
import { useModalBack } from '../lib/useModalBack'

type Account = { id: string; name: string; type: string }
type Source = { key: string; accountId: string; amount: string }

const MAX_SOURCES = 10
const toCents = (value: string) => {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) : 0
}
const formatRupees = (cents: number) => `₹${(cents / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
let sourceKey = 0
const newSource = (accountId = ''): Source => ({ key: `src-${++sourceKey}`, accountId, amount: '' })

export default function GroupedPaymentModal({ isOpen, onClose, onSuccess }: { isOpen: boolean; onClose: () => void; onSuccess: () => void }) {
  const [total, setTotal] = useState('')
  const [description, setDescription] = useState('')
  const [date, setDate] = useState(() => toIndiaDateInputValue())
  const [destinationId, setDestinationId] = useState('')
  const [sources, setSources] = useState<Source[]>([newSource(), newSource()])
  const [accounts, setAccounts] = useState<Account[]>([])
  const [loading, setLoading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  // Retries of the same payment reuse these IDs so the server returns the existing entries.
  const groupId = useRef<string>('')
  const requestIds = useRef<string[]>([])
  const requestFingerprint = useRef('')

  useEffect(() => {
    if (!isOpen) return
    let active = true
    setLoading(true)
    void supabase.from('accounts').select('id,name,type').order('name').then(({ data, error: loadError }) => {
      if (!active) return
      if (loadError) setError(safeCaughtErrorMessage(loadError, 'Could not load your accounts.'))
      else setAccounts((data || []) as Account[])
      setLoading(false)
    })
    return () => { active = false }
  }, [isOpen])

  const totalCents = toCents(total)
  const sourceCents = sources.map(source => toCents(source.amount))
  const sumCents = sourceCents.reduce((sum, value) => sum + value, 0)
  const remainingCents = totalCents - sumCents
  const chosen = sources.map(source => source.accountId).filter(Boolean)
  const distinct = new Set(chosen).size === chosen.length
  const dirty = Boolean(total || description || destinationId || sources.some(source => source.accountId || source.amount))
  const valid = totalCents > 0 && description.trim().length > 0 && sources.length >= 2 && sources.every((source, index) => source.accountId && sourceCents[index] > 0)
    && distinct && remainingCents === 0

  const reset = () => {
    setTotal(''); setDescription(''); setDate(toIndiaDateInputValue()); setDestinationId('')
    setSources([newSource(), newSource()]); setError('')
  }
  const handleClose = (succeeded = false) => {
    if (submitting) return
    if (succeeded) reset()
    onClose()
  }
  useModalBack(isOpen, () => handleClose(), dirty, 'Discard this payment?')

  const updateSource = (key: string, patch: Partial<Source>) => setSources(current => current.map(source => source.key === key ? { ...source, ...patch } : source))

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!valid || submitting) return
    setError('')
    setSubmitting(true)
    try {
      const payload = {
        p_total: totalCents / 100,
        p_to_account_id: destinationId || null,
        p_description: description.trim(),
        p_created_at: indiaDateInputToIso(date),
        p_sources: sources.map((source, index) => ({ request_id: requestIds.current[index], from_account_id: source.accountId, amount: sourceCents[index] / 100 })),
      }
      const fingerprint = JSON.stringify(payload)
      if (!groupId.current || requestFingerprint.current !== fingerprint) {
        groupId.current = crypto.randomUUID()
        requestIds.current = sources.map(() => crypto.randomUUID())
        requestFingerprint.current = fingerprint
      }
      const { error: rpcError } = await supabase.rpc('post_grouped_payment', {
        p_group_id: groupId.current,
        p_total: payload.p_total,
        p_to_account_id: payload.p_to_account_id,
        p_description: payload.p_description,
        p_created_at: payload.p_created_at,
        p_sources: sources.map((source, index) => ({ request_id: requestIds.current[index], from_account_id: source.accountId, amount: sourceCents[index] / 100 })),
      } as never)
      if (rpcError) throw rpcError
      handleClose(true)
      onSuccess()
    } catch (submitError) {
      setError(safeCaughtErrorMessage(submitError, 'Could not record this payment. Check the amounts and accounts, then retry.'))
    } finally {
      setSubmitting(false)
    }
  }

  if (!isOpen) return null

  return (
    <FinancialModal title="Pay from accounts" eyebrow="One payment, several accounts" onClose={() => handleClose()} closeLabel="Close payment" busy={submitting} className="financial-modal--split">
      <form onSubmit={handleSubmit} className="fm-form"><div className="fm-body">
        <div className="fm-money-date">
          <div className="fm-money">
            <label htmlFor="grouped-payment-total">Payment total</label>
            <div className="flex min-w-0 items-center justify-center text-4xl font-black">
              <IndianRupee className="w-8 h-8 shrink-0 text-white/50 mr-1" />
              <input id="grouped-payment-total" aria-label="Payment total" type="number" min="0.01" step="0.01" value={total} onChange={event => setTotal(event.target.value)} className="min-w-0 bg-transparent border-none outline-none text-center w-full max-w-[200px] placeholder:text-white/20 appearance-none text-white" placeholder="0.00" required disabled={submitting} />
            </div>
          </div>
          <div className="fm-date">
            <label htmlFor="grouped-payment-date" className="text-xs font-semibold tracking-wide text-white/50 uppercase">Paid on</label>
            <DateInput id="grouped-payment-date" type="date" aria-label="Paid on" max={toIndiaDateInputValue()} value={date} onChange={event => setDate(event.target.value)} className="w-full color-scheme-dark bg-black/20 border border-white/10 rounded-xl px-4 py-3 text-white outline-none focus:border-indigo-500/50" required disabled={submitting} />
          </div>
        </div>
        <div className="fm-grid">
          <label className="fm-field"><span>Description</span><input aria-label="Payment description" value={description} onChange={event => setDescription(event.target.value)} placeholder="Credit card bill" maxLength={240} className="min-w-0 rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-sm text-white outline-none placeholder:text-white/35 focus:border-emerald-400/60" required /></label>
          <label className="fm-field"><span>Paid to (optional)</span><span className="block min-w-0"><AppSelect aria-label="Account the payment goes to" value={destinationId} onChange={event => setDestinationId(event.target.value)} disabled={loading || submitting} className="min-w-0 w-full bg-black/20 border border-white/10 rounded-xl px-4 py-3 text-white outline-none focus:border-indigo-500/50 transition-colors appearance-none"><option value="">No account (expense)</option>{accounts.map(account => <option key={account.id} value={account.id}>{account.name}</option>)}</AppSelect></span></label>
        </div>

        <div className="flex flex-col gap-2">
          <p className="text-xs font-semibold tracking-wide text-white/50 uppercase">Paid from</p>
          {sources.map((source, index) => (
            <div key={source.key} className="grid grid-cols-[1fr_120px_auto] items-center gap-2">
              <AppSelect aria-label={`Source account ${index + 1}`} value={source.accountId} onChange={event => updateSource(source.key, { accountId: event.target.value })} disabled={loading || submitting} className="min-w-0 w-full bg-black/20 border border-white/10 rounded-xl px-3 py-2 text-white outline-none focus:border-indigo-500/50 appearance-none">
                <option value="">Choose account</option>
                {accounts.map(account => <option key={account.id} value={account.id}>{account.name}</option>)}
              </AppSelect>
              <input aria-label={`Amount from source ${index + 1}`} type="number" min="0.01" step="0.01" value={source.amount} onChange={event => updateSource(source.key, { amount: event.target.value })} placeholder="0.00" disabled={submitting} className="min-w-0 rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-right text-sm text-white outline-none placeholder:text-white/35 focus:border-emerald-400/60" />
              {sources.length > 2 ? <button type="button" aria-label={`Remove source ${index + 1}`} onClick={() => setSources(current => current.filter(item => item.key !== source.key))} disabled={submitting} className="grid h-9 w-9 place-items-center rounded-full border border-white/10 text-slate-300 hover:bg-white/5"><X className="h-4 w-4" /></button> : <span className="w-9" />}
            </div>
          ))}
          {sources.length < MAX_SOURCES && <button type="button" onClick={() => setSources(current => [...current, newSource()])} disabled={submitting} className="flex items-center gap-2 self-start text-xs font-semibold text-emerald-300 hover:text-emerald-200"><Plus className="h-4 w-4" /> Add another account</button>}
        </div>

        <div className="flex items-center justify-between rounded-xl bg-white/5 px-3 py-2 text-xs">
          <span className="text-slate-400">Entered {formatRupees(sumCents)} of {formatRupees(totalCents)}</span>
          <span className={remainingCents === 0 && totalCents > 0 ? 'text-emerald-300' : 'text-amber-300'}>{totalCents === 0 ? 'Enter a total' : remainingCents === 0 ? 'Matches total' : remainingCents > 0 ? `${formatRupees(remainingCents)} left to assign` : `${formatRupees(-remainingCents)} too much`}</span>
        </div>
        {!distinct && <p className="text-[11px] text-amber-300">Each source must be a different account.</p>}
        {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
      </div><footer className="fm-footer">
        <button type="button" onClick={() => handleClose()} className="h-10 flex-1 rounded-xl border border-white/15 px-3 text-sm font-semibold text-slate-200 hover:bg-white/5">Cancel</button>
        <button type="submit" disabled={submitting || loading || !valid} className="h-10 flex-1 rounded-xl bg-emerald-500 px-3 text-sm font-bold text-white hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40">{submitting ? <><Loader2 className="inline h-4 w-4 animate-spin" /> Saving...</> : 'Record payment'}</button>
      </footer></form>
    </FinancialModal>
  )
}
