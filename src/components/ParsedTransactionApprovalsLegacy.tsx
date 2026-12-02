import { useEffect, useState } from 'react'
import { ArrowDownRight, ArrowUpRight, Clock3, Loader2, MessageSquareText, RefreshCw, X } from 'lucide-react'
import { combineParsedSuggestions, dismissParsedSuggestion, refreshParsedSuggestions, useParsedTransactionSuggestions, type ParsedSuggestion } from '../lib/parsedTransactionSuggestions'
import { possibleDuplicate } from '../lib/parsedSuggestionMatching'
import { formatINR } from '../lib/formatCurrency'
import { formatIndiaDateTime, toIndiaDateInputValue } from '../lib/financeDate'

function ageLabel(timestamp: number) {
  const minutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60_000))
  if (minutes < 1) return 'Just received'
  if (minutes < 60) return `Received ${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `Received ${hours}h ago`
  return `Received ${Math.floor(hours / 24)}d ago`
}

export default function ParsedTransactionApprovals() {
  const { items, loading, error } = useParsedTransactionSuggestions()
  const [compareKey, setCompareKey] = useState<string | null>(null)
  const [combining, setCombining] = useState(false)
  useEffect(() => { refreshParsedSuggestions() }, [])
  const combine = async (first: ParsedSuggestion, second: ParsedSuggestion) => {
    setCombining(true)
    try { if (await combineParsedSuggestions(first, second)) setCompareKey(null) }
    finally { setCombining(false) }
  }
  const review = (item: ParsedSuggestion) => {
    window.dispatchEvent(new CustomEvent('rr:transaction-draft', { detail: {
      type: item.direction, amount: item.amount.toFixed(2), feeAmount: '0',
      description: item.bank ? `${item.description} · ${item.bank}${item.accountSuffix ? ` ••${item.accountSuffix}` : ''}` : item.description,
      selectedAccount: '', targetAccount: '', occurredOn: toIndiaDateInputValue(new Date(item.receivedAt)),
      parsedSuggestion: { ownerId: item.ownerId, candidateKey: item.candidateKey, ledgerRequestId: item.ledgerRequestId },
    } }))
  }
  return <section id="pending-transaction-review" aria-labelledby="parsed-transaction-approvals-title" className="surface-panel scroll-mt-24 rounded-2xl border border-[var(--brand-primary)]/25 p-4 sm:p-5">
    <div className="mb-4 flex items-start justify-between gap-3">
      <div className="flex min-w-0 items-start gap-2.5">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--brand-tint)] text-[var(--brand-primary-active)]"><MessageSquareText className="h-4 w-4" /></span>
        <div className="min-w-0"><h2 id="parsed-transaction-approvals-title" className="text-sm font-bold text-[var(--ink)]">Transaction suggestions</h2><p className="mt-0.5 text-xs leading-relaxed text-[var(--muted)]">From your Android bank SMS and notifications. Review here on any device before saving.</p></div>
      </div>
      <span className="shrink-0 rounded-full bg-[var(--surface-strong)] px-2.5 py-1 text-xs font-semibold text-[var(--muted)]" aria-label={`${items.length} transaction suggestions`}>{items.length}</span>
    </div>
    {error && <div role="status" className="mb-3 flex items-center gap-3 rounded-xl border border-[var(--line)] px-3 py-2 text-xs text-[var(--muted)]"><p className="min-w-0 flex-1">{error}</p><button type="button" onClick={refreshParsedSuggestions} className="inline-flex min-h-9 shrink-0 items-center gap-1.5 font-semibold text-[var(--brand-primary-active)]"><RefreshCw className="h-3.5 w-3.5" />Retry</button></div>}
    {loading && !items.length ? <p role="status" className="flex items-center justify-center gap-2 py-6 text-xs text-[var(--muted)]"><Loader2 className="h-4 w-4 animate-spin" />Loading suggestions…</p>
      : items.length === 0 ? <p className="rounded-xl border border-dashed border-[var(--line)] px-4 py-5 text-center text-xs leading-relaxed text-[var(--muted)]">No suggestions waiting for review. Suggestions captured on your Android phone sync here when the app is open and connected.</p>
      : <ul tabIndex={0} aria-label="Transaction suggestions list" className="parsed-suggestions-list max-h-[440px] space-y-2 overflow-x-hidden overflow-y-auto overscroll-auto pr-1">
        {items.map(item => {
          const duplicate = possibleDuplicate(item, items)
          return <li key={item.candidateKey} className="rounded-xl border border-[var(--line)] bg-[var(--surface-soft)]/70 p-3 sm:p-4">
          <div className="flex items-start gap-2.5">
            <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${item.direction === 'expense' ? 'bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]' : 'bg-[var(--success)]/10 text-[var(--success)]'}`}>{item.direction === 'expense' ? <ArrowDownRight className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}</span>
            <div className="min-w-0 flex-1"><p className="break-words text-sm font-semibold text-[var(--ink)]">{item.description}</p><p className="mt-1 text-[11px] leading-relaxed text-[var(--muted)]">{[item.bank, item.accountSuffix ? `••${item.accountSuffix}` : '', item.sources.length > 1 ? 'SMS + notification' : item.source === 'sms' ? 'Bank SMS' : 'Bank notification'].filter(Boolean).join(' · ')}</p>{item.transactionReference && <p className="mt-1 break-all text-[10px] text-[var(--muted)]">Ref {item.transactionReference}</p>}</div>
            <p className="shrink-0 text-sm font-bold tabular-nums text-[var(--ink)]">{formatINR(item.amount)}</p>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-2.5">
            <div className="min-w-0 text-[10px] text-[var(--muted)]"><p title={formatIndiaDateTime(new Date(item.receivedAt))} className="inline-flex items-center gap-1"><Clock3 className="h-3 w-3" />{ageLabel(item.receivedAt)}</p><p className="mt-0.5">{item.synced ? 'Synced to your account' : 'Saved on this phone · waiting to sync'}</p></div>
            <div className="flex shrink-0 items-center gap-1.5"><button type="button" onClick={() => review(item)} className="min-h-9 rounded-lg bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-[#141413]">Review</button><button type="button" aria-label={`Dismiss suggestion for ${item.description}`} onClick={() => dismissParsedSuggestion(item)} className="grid h-9 w-9 place-items-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-strong)]"><X className="h-4 w-4" /></button></div>
          </div>
          {duplicate && <div className="mt-2 text-[11px] text-[var(--muted)]">
            <button type="button" aria-expanded={compareKey === item.candidateKey} onClick={() => setCompareKey(current => current === item.candidateKey ? null : item.candidateKey)} className="min-h-9 font-semibold text-[var(--brand-primary-active)]">Possible duplicate · Compare</button>
            {compareKey === item.candidateKey && <div className="mt-1 space-y-2 rounded-xl border border-[var(--line)] bg-[var(--canvas)] p-3">
              <p>Same amount and nearby arrival time. Check both before combining.</p>
              {[item, duplicate].map(candidate => <div key={candidate.candidateKey} className="rounded-lg bg-[var(--surface-soft)] p-2.5"><p className="break-words font-semibold text-[var(--ink)]">{candidate.description} · {formatINR(candidate.amount)}</p><p className="mt-0.5">{candidate.source === 'sms' ? 'SMS' : 'Notification'} · {formatIndiaDateTime(new Date(candidate.receivedAt))}</p><p>{[candidate.bank, candidate.accountSuffix ? `••${candidate.accountSuffix}` : ''].filter(Boolean).join(' · ') || 'Bank / account not identified'}</p></div>)}
              <div className="flex flex-wrap items-center gap-2"><button type="button" disabled={combining || !item.synced || !duplicate.synced} onClick={() => void combine(item, duplicate)} className="min-h-9 rounded-lg bg-[var(--brand-primary)] px-3 py-2 font-semibold text-[#141413] disabled:opacity-50">{combining ? 'Combining…' : 'Combine into one'}</button><button type="button" disabled={combining} onClick={() => setCompareKey(null)} className="min-h-9 px-3 py-2">Close comparison</button></div>
            </div>}
          </div>}
        </li>})}
      </ul>}
  </section>
}
