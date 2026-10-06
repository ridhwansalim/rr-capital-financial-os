import { useEffect, useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ArrowDownLeft, ArrowUpRight, CalendarClock, Loader2, ReceiptText, UserRound, Wallet } from 'lucide-react'
import { supabase } from '../lib/supabase'
import PageHeader from '../components/PageHeader'
import { formatIndiaDate } from '../lib/financeDate'

type Obligation = { id: string; type: string; amount: number; total_amount: number; description: string | null; reason: string | null; status: string; is_emi: boolean; created_at: string; creditor_profile_id: string | null; debtor_profile_id: string | null; contact_id: string | null; shadow_contact_id: string | null }
type Interaction = { id: string; title: string; detail: string; amount: number; date: string; kind: string; direction: number }
const money = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`

export default function Customer360() {
  const { id = '' } = useParams()
  const [params] = useSearchParams()
  const kind = params.get('kind') === 'profile' ? 'profile' : 'contact'
  const [name, setName] = useState('Customer')
  const [obligations, setObligations] = useState<Obligation[]>([])
  const [transactions, setTransactions] = useState<Array<Record<string, unknown>>>([])
  const [settlements, setSettlements] = useState<Array<Record<string, unknown>>>([])
  const [emis, setEmis] = useState<Array<Record<string, unknown>>>([])
  const [busy, setBusy] = useState(true)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      setBusy(true)
      const [contact, profile, obligationResult, transactionResult, emiResult] = await Promise.all([
        kind === 'contact' ? supabase.from('contacts').select('name').eq('id', id).maybeSingle() : Promise.resolve({ data: null, error: null }),
        kind === 'profile' ? supabase.rpc('profile_labels', { p_profile_ids: [id] }) : Promise.resolve({ data: null, error: null }),
        supabase.from('obligations').select('id,type,amount,total_amount,description,reason,status,is_emi,created_at,creditor_profile_id,debtor_profile_id,contact_id,shadow_contact_id').or(kind === 'profile' ? `creditor_profile_id.eq.${id},debtor_profile_id.eq.${id},profile_id.eq.${id}` : `contact_id.eq.${id},shadow_contact_id.eq.${id}`).order('created_at', { ascending: false }).limit(200),
        supabase.from('transactions').select('id,amount,description,created_at,contact_id,tagged_profile_id,from_account_id,to_account_id').eq(kind === 'profile' ? 'tagged_profile_id' : 'contact_id', id).order('created_at', { ascending: false }).limit(200),
        supabase.from('recurring_emis').select('*').or(kind === 'profile' ? `counterparty_profile_id.eq.${id}` : `shadow_contact_id.eq.${id}`).order('created_at', { ascending: false }).limit(50),
      ])
      if (cancelled) return
      if (contact.data?.name) setName(contact.data.name)
      const profileRow = Array.isArray(profile.data) ? profile.data[0] as { full_name?: string | null; username?: string | null } | undefined : undefined
      if (profileRow) setName(profileRow.full_name || profileRow.username || 'RR Capital member')
      if (obligationResult.error) console.warn('Some customer obligations are unavailable')
      if (transactionResult.error) console.warn('Some customer transactions are unavailable')
      const obligationRows = (obligationResult.data || []) as Obligation[]
      setObligations(obligationRows)
      setTransactions((transactionResult.data || []) as Array<Record<string, unknown>>)
      setEmis((emiResult.data || []) as Array<Record<string, unknown>>)
      const obligationIds = obligationRows.map(row => row.id)
      if (obligationIds.length) {
        const settlementResult = await supabase.from('settlements').select('*').in('obligation_id', obligationIds).order('created_at', { ascending: false }).limit(100)
        if (cancelled) return
        setSettlements((settlementResult.data || []) as Array<Record<string, unknown>>)
      } else {
        setSettlements([])
      }
      setBusy(false)
    })()
    return () => { cancelled = true }
  }, [id, kind])

  const active = obligations.filter(row => ['ACCEPTED', 'ACTIVE', 'PENDING'].includes(row.status))
  const { lent, borrowed } = active.reduce((totals, row) => {
    const owedToMe = kind === 'contact' ? row.type === 'lent' : row.creditor_profile_id !== id
    if (owedToMe) totals.lent += Number(row.amount)
    else totals.borrowed += Number(row.amount)
    return totals
  }, { lent: 0, borrowed: 0 })
  const interactions = useMemo<Interaction[]>(() => [
    ...obligations.map(row => ({ id: `ob-${row.id}`, title: row.description || row.reason || (row.is_emi ? 'Installment' : 'Debt / IOU'), detail: `${row.type} · ${row.status}${row.is_emi ? ' · EMI' : ''}`, amount: Number(row.amount), date: row.created_at, kind: 'Obligation', direction: row.type === 'lent' ? 1 : -1 })),
    ...transactions.map((row, index) => ({ id: `tx-${String(row.id || index)}`, title: String(row.description || 'Transaction'), detail: 'Ledger transaction', amount: Number(row.amount || 0), date: String(row.created_at || ''), kind: 'Transaction', direction: row.from_account_id ? -1 : 1 })),
    ...settlements.map((row, index) => ({ id: `st-${String(row.id || index)}`, title: 'Settlement', detail: String(row.status || 'Payment'), amount: Number(row.amount || 0), date: String(row.created_at || ''), kind: 'Settlement', direction: 0 })),
    ...emis.map((row, index) => ({ id: `emi-${String(row.id || index)}`, title: String(row.name || 'Recurring EMI'), detail: `EMI · ${String(row.status || '')}`, amount: Number(row.amount || 0), date: String(row.created_at || ''), kind: 'EMI', direction: 0 })),
  ].sort((a, b) => b.date.localeCompare(a.date)), [obligations, transactions, settlements, emis])

  return <div className="page-shell mx-auto w-full max-w-5xl space-y-5 pb-24">
    <PageHeader title={name} description="Customer relationship and financial history" icon={<UserRound className="text-[var(--brand-primary)]" />} action={<Link to={`/debts?${kind === 'profile' ? `profile_id=${id}` : `contact_id=${id}`}`} className="rounded-xl bg-[var(--brand-primary)] px-4 py-2.5 text-sm font-semibold text-white">Settle up</Link>} />
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4"><Metric label="Owed to you" value={money(lent)} /><Metric label="You owe" value={money(borrowed)} /><Metric label="Net position" value={money(lent - borrowed)} /><Metric label="Active EMIs" value={String(emis.filter(row => row.status === 'ACTIVE').length)} /></div>
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_17rem]">
      <section className="surface-panel rounded-2xl p-4 sm:p-5"><h2 className="mb-4 flex items-center gap-2 font-bold"><ReceiptText className="h-4 w-4 text-[var(--brand-primary)]" />Complete interaction history</h2>{busy ? <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin" /></div> : <div className="space-y-2">{interactions.map(item => { const Icon = item.kind === 'Transaction' ? (item.direction < 0 ? ArrowUpRight : ArrowDownLeft) : item.kind === 'EMI' ? CalendarClock : Wallet; return <div key={item.id} className="flex items-center gap-3 rounded-xl bg-[var(--surface)]/60 p-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]"><Icon className="h-4 w-4" /></span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{item.title}</span><span className="block truncate text-xs text-[var(--muted)]">{item.detail} · {item.kind}</span></span><span className="text-right"><span className="block text-sm font-semibold">{money(item.amount)}</span><span className="text-[10px] text-[var(--muted)]">{item.date ? formatIndiaDate(item.date) : ''}</span></span></div> })}{!interactions.length && <p className="py-10 text-center text-sm text-[var(--muted)]">No shared financial history yet.</p>}</div>}</section>
      <aside className="surface-panel h-fit rounded-2xl p-4"><h2 className="mb-3 font-bold">Relationship</h2><p className="text-sm text-[var(--muted)]">{active.length} active obligation{active.length === 1 ? '' : 's'}</p><p className="mt-2 text-sm text-[var(--muted)]">{settlements.length} settlement record{settlements.length === 1 ? '' : 's'}</p><Link to={`/ledger?${kind === 'profile' ? `profile_id=${id}` : `contact_id=${id}`}`} className="mt-4 inline-flex text-sm font-semibold text-[var(--brand-primary)]">View ledger →</Link></aside>
    </div>
  </div>
}

function Metric({ label, value }: { label: string; value: string }) { return <section className="surface-panel rounded-2xl p-4"><p className="text-xs text-[var(--muted)]">{label}</p><p className="mt-1 truncate text-lg font-bold">{value}</p></section> }
