import { useCallback, useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { safeBackendErrorMessage } from '../lib/safeErrorMessages'
import { toSplitPrefill, type SplitPrefill, type SplitPrefillRow } from '../lib/splitPrefill'
import SplitExpenseModal from './SplitExpenseModal'

type InboxItem = {
  id: string
  kind: 'VOID' | 'EDIT' | 'UNDO_REPAYMENT'
  status: 'PENDING_APPROVAL' | 'COMPLETED' | 'DECLINED' | 'CANCELLED'
  reason: string
  created_at: string
  reopened: boolean
  proposed: SplitPrefillRow | null
  direction: 'incoming' | 'outgoing'
  description: string | null
  amount: number | string | null
  initiator_name: string
  my_status: 'PENDING' | 'ACCEPTED' | 'DECLINED' | null
  waiting_on: string[]
}

const money = (value: number | string | null) => value == null ? '' : `₹${Number(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

const describe = (item: InboxItem) => {
  const what = item.kind === 'UNDO_REPAYMENT' ? 'undo a repayment'
    : item.kind === 'EDIT' ? 'edit a split bill' : 'cancel a split bill'
  return `${what}${item.description ? ` “${item.description}”` : ''}${item.amount != null ? ` (${money(item.amount)})` : ''}`
}

// Split and repayment change requests: incoming ones to accept or decline, and the owner's own
// requests with who they are waiting on. An approved edit can be re-entered from here.
export default function SplitChangeRequests() {
  const [items, setItems] = useState<InboxItem[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [reentry, setReentry] = useState<{ id: string; prefill: SplitPrefill } | null>(null)

  const load = useCallback(async () => {
    const { data, error: loadError } = await supabase.rpc('split_change_inbox')
    if (loadError) { setError(safeBackendErrorMessage(loadError, 'Change requests could not be loaded.')); setLoading(false); return }
    setItems((data || []) as InboxItem[])
    setLoading(false)
  }, [])

  useEffect(() => { void load() }, [load])

  const decide = async (id: string, accept: boolean) => {
    setBusy(id); setError('')
    const { error: decideError } = await supabase.rpc('decide_split_change', { p_request_id: id, p_accept: accept } as never)
    setBusy('')
    if (decideError) { setError(safeBackendErrorMessage(decideError, 'This request could not be answered. It may already have been decided.')); return }
    await load()
  }

  const cancel = async (id: string) => {
    if (!window.confirm('Withdraw this change request? Nothing changes.')) return
    setBusy(id); setError('')
    const { error: cancelError } = await supabase.rpc('cancel_split_change', { p_request_id: id } as never)
    setBusy('')
    if (cancelError) { setError(safeBackendErrorMessage(cancelError, 'This request could not be withdrawn.')); return }
    await load()
  }

  const incoming = items.filter(item => item.direction === 'incoming' && item.my_status === 'PENDING' && item.status === 'PENDING_APPROVAL')
  const outgoingPending = items.filter(item => item.direction === 'outgoing' && item.status === 'PENDING_APPROVAL')
  const readyToReenter = items.filter(item => item.direction === 'outgoing' && item.kind === 'EDIT' && item.status === 'COMPLETED' && !item.reopened && item.proposed)

  const content = (loading || (!incoming.length && !outgoingPending.length && !readyToReenter.length && !error)) ? null : <section aria-label="Split change requests" className="mb-4 space-y-2">
    {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
    {incoming.map(item => <article key={item.id} className="rounded-2xl border border-amber-400/30 bg-amber-500/5 p-4">
      <p className="text-sm text-slate-100"><span className="font-semibold">{item.initiator_name}</span> wants to {describe(item)}.</p>
      <p className="mt-1 text-xs text-slate-300">Reason: {item.reason}</p>
      <div className="mt-3 flex gap-2">
        <button type="button" disabled={busy === item.id} onClick={() => void decide(item.id, true)} className="h-9 rounded-xl bg-emerald-500 px-4 text-sm font-bold text-white hover:bg-emerald-400 disabled:opacity-40">Accept</button>
        <button type="button" disabled={busy === item.id} onClick={() => void decide(item.id, false)} className="h-9 rounded-xl border border-rose-400/40 px-4 text-sm font-semibold text-rose-300 hover:bg-rose-500/10 disabled:opacity-40">Decline</button>
        {busy === item.id && <Loader2 className="h-4 w-4 animate-spin text-slate-400" />}
      </div>
    </article>)}
    {outgoingPending.map(item => <article key={item.id} className="rounded-2xl border border-white/10 bg-white/5 p-4">
      <p className="text-sm text-slate-100">Waiting for {item.waiting_on.length ? item.waiting_on.join(', ') : 'approval'} to answer your request to {describe(item)}.</p>
      <p className="mt-1 text-xs text-slate-400">Reason: {item.reason}. The split stays as it is until everyone accepts.</p>
      <button type="button" disabled={busy === item.id} onClick={() => void cancel(item.id)} className="mt-3 h-9 rounded-xl border border-white/15 px-4 text-sm font-semibold text-slate-200 hover:bg-white/5 disabled:opacity-40">Withdraw request</button>
    </article>)}
    {readyToReenter.map(item => <article key={item.id} className="rounded-2xl border border-emerald-400/30 bg-emerald-500/5 p-4">
      <p className="text-sm text-slate-100">Approved: the split was changed to allow a correction. Enter the corrected split now.</p>
      <button type="button" onClick={() => setReentry({ id: item.id, prefill: toSplitPrefill(item.proposed as SplitPrefillRow) })} className="mt-3 h-9 rounded-xl bg-emerald-500 px-4 text-sm font-bold text-white hover:bg-emerald-400">Re-enter split</button>
    </article>)}
  </section>

  return <>{content}{reentry && <SplitExpenseModal isOpen initial={reentry.prefill} onClose={() => setReentry(null)} onSuccess={() => { void supabase.rpc('mark_split_change_reopened', { p_request_id: reentry.id } as never).then(() => load()) }} />}</>
}
