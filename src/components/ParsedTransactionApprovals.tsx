import { Fragment, useEffect, useMemo, useState } from 'react'
import { ArrowDownRight, ArrowUpRight, Bell, CheckCheck, ChevronRight, Clock3, CloudUpload, Copy, Inbox, Loader2, MessageSquareText, RefreshCw, X } from 'lucide-react'
import { combineParsedSuggestions, dismissParsedSuggestion, refreshParsedSuggestions, useParsedTransactionSuggestions, type ParsedSuggestion } from '../lib/parsedTransactionSuggestions'
import { possibleDuplicate } from '../lib/parsedSuggestionMatching'
import { formatINR } from '../lib/formatCurrency'
import { formatIndiaDate, formatIndiaDateTime, toIndiaDateInputValue } from '../lib/financeDate'
import '../styles/transaction-suggestions.css'

function ageLabel(timestamp: number) {
  const minutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60_000))
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.floor(hours / 24)}d ago`
}

// Approved on web; use the same responsive inbox on web and Android.
export default function ParsedTransactionApprovals() {
  return <TransactionSuggestions />
}

function TransactionSuggestions() {
  const { items, loading, error } = useParsedTransactionSuggestions()
  const [compareKey, setCompareKey] = useState<string | null>(null)
  const [combining, setCombining] = useState(false)
  useEffect(() => { refreshParsedSuggestions() }, [])

  const groups = useMemo(() => {
    const today = toIndiaDateInputValue()
    const yesterday = toIndiaDateInputValue(new Date(Date.now() - 86_400_000))
    const byDate = new Map<string, { label: string; items: ParsedSuggestion[] }>()
    for (const item of items) {
      const date = new Date(item.receivedAt)
      const key = toIndiaDateInputValue(date)
      const group = byDate.get(key) || { label: key === today ? 'Today' : key === yesterday ? 'Yesterday' : formatIndiaDate(date, { day: 'numeric', month: 'short', year: 'numeric' }), items: [] }
      group.items.push(item)
      byDate.set(key, group)
    }
    return [...byDate.entries()]
  }, [items])
  const duplicates = useMemo(() => new Map(items.map(item => [item.candidateKey, possibleDuplicate(item, items)])), [items])
  const waitingToSync = items.some(item => !item.synced)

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

  return <section id="pending-transaction-review" aria-labelledby="parsed-transaction-approvals-title" className="ps-inbox">
    <header className="ps-inbox__header">
      <span className="ps-inbox__mark" aria-hidden="true"><MessageSquareText /></span>
      <div className="ps-inbox__heading"><h2 id="parsed-transaction-approvals-title">Transaction suggestions</h2><p>Review before adding to your ledger.</p></div>
      <div className="ps-inbox__count" aria-label={`${items.length} suggestions awaiting review`}><strong>{items.length}</strong><span>to review</span></div>
    </header>

    {error && <div role="status" className="ps-inbox__notice"><p>{error}</p><button type="button" onClick={refreshParsedSuggestions}><RefreshCw />Retry</button></div>}
    {loading && !items.length ? <div role="status" className="ps-inbox__empty"><Loader2 className="animate-spin" />Loading your suggestions…</div>
      : items.length === 0 ? <div className="ps-inbox__empty"><Inbox aria-hidden="true" /><strong>All caught up</strong><p>New bank SMS and notification suggestions appear here when your phone syncs.</p></div>
      : <>
        <div className="ps-inbox__toolbar"><span className="ps-inbox__sync" title="Only parsed summaries are synced to your account. Raw messages stay on your phone.">{waitingToSync || error ? <CloudUpload aria-hidden="true" /> : <CheckCheck aria-hidden="true" />}{error ? 'Sync needs attention' : waitingToSync ? 'Waiting to sync' : 'Account synced'}</span><span>Newest first</span></div>
        <ul tabIndex={0} aria-label="Transaction suggestions list" className="parsed-suggestions-list ps-inbox__list">
          {groups.map(([dateKey, group]) => <Fragment key={dateKey}>
            <li className="ps-inbox__date" role="presentation"><span>{group.label}</span></li>
            {group.items.map(item => {
              const duplicate = duplicates.get(item.candidateKey)
              const expanded = Boolean(duplicate && compareKey === item.candidateKey)
              const combinedSources = item.sources.length > 1
              return <li key={item.candidateKey} className={`ps-card${item.direction === 'income' ? ' ps-card--income' : ''}${expanded ? ' ps-card--comparing' : ''}`}>
                <div className="ps-card__main">
                  <span className="ps-card__icon" aria-hidden="true">{item.direction === 'expense' ? <ArrowDownRight /> : <ArrowUpRight />}</span>
                  <div className="ps-card__identity"><h3 title={item.description}>{item.description}</h3><div className="ps-card__account">{item.bank && <span>{item.bank}</span>}{item.bank && item.accountSuffix && <i aria-hidden="true" />}{item.accountSuffix && <b>••{item.accountSuffix}</b>}{!item.bank && !item.accountSuffix && <span>Bank transaction</span>}</div></div>
                  <div className="ps-card__amount"><strong>{formatINR(item.amount)}</strong><span>{item.direction === 'expense' ? 'Expense' : 'Income'}</span></div>
                </div>
                <div className="ps-card__details">
                  <span className={`ps-source${combinedSources ? ' ps-source--combined' : ''}`} title={combinedSources ? 'Matched SMS and notification combined into one suggestion' : 'Captured on your Android phone'}>{combinedSources ? <Copy aria-hidden="true" /> : item.source === 'sms' ? <MessageSquareText aria-hidden="true" /> : <Bell aria-hidden="true" />}{combinedSources ? 'SMS + notification' : item.source === 'sms' ? 'Bank SMS' : 'Notification'}</span>
                  {!item.synced && <span className="ps-source"><CloudUpload aria-hidden="true" />Sync pending</span>}
                  {item.transactionReference && <span className="ps-card__reference" title={`Transaction reference: ${item.transactionReference}`}>Ref {item.transactionReference}</span>}
                </div>
                <footer className="ps-card__footer">
                  <time className="ps-card__age" dateTime={new Date(item.receivedAt).toISOString()} title={formatIndiaDateTime(new Date(item.receivedAt))}><Clock3 aria-hidden="true" />{ageLabel(item.receivedAt)}</time>
                  <div className="ps-card__actions"><button type="button" onClick={() => review(item)} className="ps-card__review">Review<ChevronRight aria-hidden="true" /></button><button type="button" className="ps-card__dismiss" title="Dismiss suggestion" aria-label={`Dismiss suggestion for ${item.description}`} onClick={() => dismissParsedSuggestion(item)}><X aria-hidden="true" /></button></div>
                </footer>
                {duplicate && <>
                  <button type="button" className="ps-card__duplicate" aria-expanded={expanded} aria-controls={`ps-compare-${item.candidateKey}`} onClick={() => setCompareKey(current => current === item.candidateKey ? null : item.candidateKey)}><span><Copy aria-hidden="true" />Possible duplicate · Compare</span><ChevronRight aria-hidden="true" /></button>
                  {expanded && <div id={`ps-compare-${item.candidateKey}`} className="ps-compare">
                    <p>Same amount, nearby arrival time. Check both before combining.</p>
                    <div className="ps-compare__grid">{[item, duplicate].map(candidate => <div key={candidate.candidateKey} className="ps-compare__item"><span>{candidate.source === 'sms' ? 'Bank SMS' : 'Notification'}</span><strong>{formatINR(candidate.amount)}</strong><p>{candidate.description}</p><p>{[candidate.bank, candidate.accountSuffix ? `••${candidate.accountSuffix}` : ''].filter(Boolean).join(' · ') || 'Bank / account not identified'}</p><p>{formatIndiaDateTime(new Date(candidate.receivedAt))}</p></div>)}</div>
                    <div className="ps-compare__actions"><button type="button" className="ps-compare__combine" disabled={combining || !item.synced || !duplicate.synced} onClick={() => void combine(item, duplicate)}>{combining ? 'Combining…' : 'Combine into one'}</button><button type="button" className="ps-compare__close" disabled={combining} onClick={() => setCompareKey(null)}>Close comparison</button></div>
                  </div>}
                </>}
              </li>
            })}
          </Fragment>)}
        </ul>
      </>}
  </section>
}
