import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowDownLeft, ArrowUpRight, ArrowRightLeft, CreditCard, Landmark, Loader2, Users, Wallet, Pencil, ReceiptText } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { formatIndiaDate, indiaDateStartToIso, toIndiaDateInputValue } from '../lib/financeDate'
import { sharedCreditAvailable } from '../lib/accountRelations'
import PageHeader from '../components/PageHeader'
import EditAccountModal from '../components/EditAccountModal'
import TransactionModal, { type TransactionDraft } from '../components/TransactionModal'

type AccountRow = { id: string; owner_id: string; name: string; type: string; credit_limit: number; opening_balance: number; opening_date: string; institution: string | null; card_network: string | null; statement_day: number | null; due_day: number | null; notes: string | null; credit_limit_group_id: string | null; last_four: string | null }
type TxRow = { id: string; amount: number; fee_amount: number | null; description: string | null; created_at: string; from_account_id: string | null; to_account_id: string | null; contact_id: string | null; tagged_profile_id: string | null }

const money = (amount: number) => `₹${amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`

export default function AccountDetail() {
  const { id = '' } = useParams()
  const [account, setAccount] = useState<AccountRow | null>(null)
  const [balance, setBalance] = useState(0)
  const [linked, setLinked] = useState<AccountRow[]>([])
  const [linkedCreditUsed, setLinkedCreditUsed] = useState(0)
  const [linkedBalances, setLinkedBalances] = useState<Record<string, number>>({})
  const [transactions, setTransactions] = useState<TxRow[]>([])
  const [busy, setBusy] = useState(true)
  const [editing, setEditing] = useState(false)
  const [expenseDraft, setExpenseDraft] = useState<TransactionDraft | null>(null)
  const [masterLimit, setMasterLimit] = useState(0)
  const [viewerId, setViewerId] = useState('')

  const load = useCallback(async () => {
    setBusy(true)
    try {
      const { data: { user } } = await supabase.auth.getUser()
      setViewerId(user?.id || '')
      const { data: accountData, error } = await supabase.from('accounts').select('*').eq('id', id).single()
      if (error) throw error
      const row = accountData as AccountRow
      setAccount(row)
      const [balanceResult, txResult, memberResult, groupResult, poolResult] = await Promise.all([
        supabase.from('account_balances').select('id,balance').eq('id', id).maybeSingle(),
        supabase.from('transactions').select('id,amount,fee_amount,description,created_at,from_account_id,to_account_id,contact_id,tagged_profile_id').or(`from_account_id.eq.${id},to_account_id.eq.${id}`).order('created_at', { ascending: false }).limit(200),
        supabase.from('account_members').select('id,profile_id,status,invited_by').eq('account_id', id),
        row.credit_limit_group_id ? supabase.from('accounts').select('*').eq('credit_limit_group_id', row.credit_limit_group_id) : Promise.resolve({ data: [row], error: null }),
        row.credit_limit_group_id ? supabase.from('shared_credit_limit_groups').select('credit_limit').eq('id', row.credit_limit_group_id).maybeSingle() : Promise.resolve({ data: { credit_limit: row.credit_limit }, error: null }),
      ])
      if (balanceResult.error) throw balanceResult.error
      setBalance(Number(balanceResult.data?.balance || 0))
      setTransactions((txResult.data || []) as TxRow[])
      if (groupResult.error) throw groupResult.error
      setLinked((groupResult.data || [row]) as AccountRow[])
      if (poolResult.error) throw poolResult.error
      setMasterLimit(Number(poolResult.data?.credit_limit || row.credit_limit || 0))
      if (memberResult.error) throw memberResult.error
      const related = (groupResult.data || [row]) as AccountRow[]
      const relatedBalances = await supabase.from('account_balances').select('id,balance').in('id',related.map(item => item.id))
      if (relatedBalances.error) throw relatedBalances.error
      setLinkedBalances(Object.fromEntries((relatedBalances.data || []).map(item => [item.id, Number(item.balance || 0)])))
      setLinkedCreditUsed((relatedBalances.data || []).reduce((sum, item) => sum + Math.max(0,-Number(item.balance || 0)),0))
    } catch (error) { console.error('Could not load account details', error) }
    finally { setBusy(false) }
  }, [id])

  useEffect(() => { void load() }, [load])
  const thisMonth = useMemo(() => {
    const monthStart = indiaDateStartToIso(`${toIndiaDateInputValue().slice(0, 7)}-01`)
    const txs = transactions.filter(tx => tx.created_at >= monthStart)
    return txs.reduce((totals, tx) => {
      if (tx.to_account_id === id) totals.inflow += Number(tx.amount)
      if (tx.from_account_id === id) totals.outflow += Number(tx.amount) + Number(tx.fee_amount || 0)
      return totals
    }, { inflow: 0, outflow: 0 })
  }, [transactions, id])

  if (busy) return <div className="page-shell flex min-h-72 items-center justify-center"><Loader2 className="h-7 w-7 animate-spin text-[var(--brand-primary)]" /></div>
  if (!account) return <div className="page-shell"><PageHeader title="Account unavailable" description="This account is missing or you do not have access." icon={<Wallet />} /><Link to="/accounts" className="text-sm font-semibold text-[var(--brand-primary)]">Back to Accounts</Link></div>

  const isCredit = ['credit','credit_card','pay_later'].includes(account.type)
  const outstanding = Math.max(0, -balance)
  const limit = account.credit_limit_group_id ? masterLimit : Number(account.credit_limit || 0)
  const available = isCredit ? (account.credit_limit_group_id ? sharedCreditAvailable(limit,[-linkedCreditUsed]) : limit - outstanding) : 0
  const utilization = limit > 0 ? Math.max(0, Math.min(100, ((limit - available) / limit) * 100)) : 0

  return <div className="page-shell mx-auto w-full max-w-5xl space-y-5 pb-24">
    <PageHeader title={account.name} description={[account.institution, account.card_network, account.last_four ? `••${account.last_four}` : null, account.type.replace(/_/g,' ')].filter(Boolean).join(' · ')} icon={isCredit ? <CreditCard className="text-[var(--brand-primary)]" /> : <Landmark className="text-[var(--brand-primary)]" />} />
    <div className="flex flex-wrap gap-2">{account.owner_id === viewerId && <button type="button" onClick={() => setEditing(true)} className="surface-button inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold"><Pencil className="h-4 w-4" />Edit account details</button>}<button type="button" onClick={() => setExpenseDraft({ type: 'expense', amount: '', feeAmount: '0', description: `Bank fee / interest · ${account.name}`, selectedAccount: account.id, targetAccount: '' })} className="surface-button inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold"><ReceiptText className="h-4 w-4" />Record deduction / fee</button></div>
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Metric title={isCredit ? 'Outstanding' : 'Available balance'} value={money(isCredit ? outstanding : balance)} danger={!isCredit && balance < 0} />
      {isCredit && <Metric title="Available credit" value={money(available)} />}
      <Metric title="This month in" value={money(thisMonth.inflow)} />
      <Metric title="This month out" value={money(thisMonth.outflow)} />
    </div>
    {isCredit && <section className="surface-panel rounded-2xl p-5"><div className="mb-2 flex justify-between text-sm"><span className="font-semibold">{account.credit_limit_group_id ? 'Combined credit limit' : 'Credit limit'}</span><span className={available < 0 ? 'font-semibold text-rose-500' : ''}>{money(available)} available · {utilization.toFixed(0)}% used</span></div><div className="h-2 overflow-hidden rounded-full bg-black/15"><div className="h-full rounded-full bg-[var(--brand-primary)]" style={{ width: `${utilization}%` }} /></div><p className="mt-2 text-xs text-[var(--muted)]">{money(limit)} {account.credit_limit_group_id ? 'shared across linked cards' : 'total limit'} · This card: {money(outstanding)} outstanding</p></section>}
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <section className="surface-panel min-w-0 rounded-2xl p-4 sm:p-5"><div className="mb-4 flex items-center justify-between"><h2 className="font-bold">Account ledger</h2><span className="text-xs text-[var(--muted)]">{transactions.length} recent entries</span></div><div className="space-y-2">
        {transactions.map(tx => { const incoming = tx.to_account_id === id; const transfer = Boolean(tx.to_account_id && tx.from_account_id); const Icon = transfer ? ArrowRightLeft : incoming ? ArrowDownLeft : ArrowUpRight; return <Link key={tx.id} to={tx.contact_id ? `/ledger?contact_id=${tx.contact_id}` : tx.tagged_profile_id ? `/ledger?profile_id=${tx.tagged_profile_id}` : '/ledger'} className="flex items-center gap-3 rounded-xl bg-[var(--surface)]/60 p-3"><span className="grid h-9 w-9 place-items-center rounded-full bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]"><Icon className="h-4 w-4" /></span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{tx.description || (transfer ? 'Transfer' : incoming ? 'Deposit' : 'Expense')}</span><span className="text-xs text-[var(--muted)]">{formatIndiaDate(tx.created_at)}</span></span><span className={`text-sm font-bold ${incoming ? 'text-emerald-500' : 'text-[var(--ink)]'}`}>{incoming ? '+' : '−'}{money(Number(tx.amount))}</span></Link> })}
        {!transactions.length && <p className="py-8 text-center text-sm text-[var(--muted)]">No transactions recorded for this account yet.</p>}
      </div></section>
      <aside className="space-y-4"><section className="surface-panel rounded-2xl p-4"><h2 className="mb-3 flex items-center gap-2 font-bold"><Users className="h-4 w-4" />Account details</h2><dl className="space-y-3 text-sm">{[['Tracks from',formatIndiaDate(account.opening_date)],['Statement day',account.statement_day ? `Day ${account.statement_day}` : 'Not set'],['Due day',account.due_day ? `Day ${account.due_day}` : 'Not set']].map(([label,value])=><div key={label} className="flex justify-between gap-3"><dt className="text-[var(--muted)]">{label}</dt><dd className="text-right font-medium">{value}</dd></div>)}</dl>{account.notes && <p className="mt-4 border-t border-[var(--line)] pt-3 text-xs text-[var(--muted)]">{account.notes}</p>}</section>
      {linked.length > 1 && <section className="surface-panel rounded-2xl p-4"><h2 className="mb-2 font-bold">Shared credit pool</h2><p className="mb-3 text-xs text-[var(--muted)]">{money(limit)} combined limit · {money(available)} available</p>{linked.map(item=><Link key={item.id} to={`/accounts/${item.id}`} className="flex items-center justify-between gap-2 border-t border-[var(--line)] py-2 text-sm"><span className="flex min-w-0 items-center gap-2 truncate"><CreditCard className="h-4 w-4 shrink-0 text-[var(--brand-primary)]" />{item.name}{item.id===account.id && <span className="rounded-full bg-[var(--brand-primary)]/10 px-1.5 py-0.5 text-[9px] text-[var(--brand-primary)]">This card</span>}</span><span className="shrink-0 text-xs text-[var(--muted)]">{money(Math.max(0,-(linkedBalances[item.id] || 0)))} used</span></Link>)}</section>}</aside>
    </div>
    <EditAccountModal isOpen={editing} onClose={() => setEditing(false)} onSuccess={() => { setEditing(false); void load() }} account={{ ...account, balance }} />
    <TransactionModal isOpen={!!expenseDraft} initialDraft={expenseDraft} onClose={() => { setExpenseDraft(null); void load() }} />
  </div>
}

function Metric({ title, value, danger = false }: { title: string; value: string; danger?: boolean }) { return <section className="surface-panel rounded-2xl p-4"><p className="text-xs text-[var(--muted)]">{title}</p><p className={`mt-1 truncate text-lg font-bold sm:text-xl ${danger ? 'text-rose-500' : ''}`}>{value}</p></section> }
