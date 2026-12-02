import AnimatedNumber from '../components/motion/AnimatedNumber'
import { useCallback, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowDownLeft, ArrowUpRight, ArrowRightLeft, CreditCard, Landmark, Loader2, Users, Wallet, Pencil, ReceiptText } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { usePageOwnerId, usePageSnapshot } from '../lib/pageData'
import { formatIndiaDate, indiaDateStartToIso, toIndiaDateInputValue } from '../lib/financeDate'
import { sharedCreditAvailable } from '../lib/accountRelations'
import { formatINR } from '../lib/formatCurrency'
import PageHeader from '../components/PageHeader'
import EditAccountModal from '../components/EditAccountModal'
import TransactionModal, { type TransactionDraft } from '../components/TransactionModal'
import type { LoanTerms } from '../lib/loanTerms'

type AccountRow = LoanTerms & { id: string; owner_id: string; secondary_owner_id?: string | null; name: string; type: string; credit_limit: number; opening_balance: number; opening_date: string; institution: string | null; card_network: string | null; statement_day: number | null; due_day: number | null; notes: string | null; credit_limit_group_id: string | null; last_four: string | null }
type TxRow = { id: string; amount: number; fee_amount: number | null; description: string | null; created_at: string; from_account_id: string | null; to_account_id: string | null; contact_id: string | null; tagged_profile_id: string | null }

const money = (amount: number) => formatINR(amount)

export default function AccountDetail() {
  const { id = '' } = useParams()
  const [editing, setEditing] = useState(false)
  const [expenseDraft, setExpenseDraft] = useState<TransactionDraft | null>(null)
  const viewerId = usePageOwnerId() || ''
  const readAccount = useCallback(async (signal: AbortSignal) => {
    const [accountResult, balanceResult, txResult, memberResult] = await Promise.all([
      supabase.from('accounts').select('*').eq('id', id).abortSignal(signal).maybeSingle(),
      supabase.from('account_balances').select('id,balance').abortSignal(signal),
      supabase.from('transactions').select('id,amount,fee_amount,description,created_at,from_account_id,to_account_id,contact_id,tagged_profile_id').or(`from_account_id.eq.${id},to_account_id.eq.${id}`).order('created_at', { ascending: false }).limit(200).abortSignal(signal),
      supabase.from('account_members').select('id,profile_id,status,invited_by').eq('account_id', id).abortSignal(signal),
    ])
    for (const result of [accountResult, balanceResult, txResult, memberResult]) if (result.error) throw result.error
    const row = accountResult.data as AccountRow | null
    const [groupResult, poolResult] = await Promise.all([
      row?.credit_limit_group_id ? supabase.from('accounts').select('*').eq('credit_limit_group_id', row.credit_limit_group_id).abortSignal(signal) : Promise.resolve({data:row?[row]:[],error:null}),
      row?.credit_limit_group_id ? supabase.from('shared_credit_limit_groups').select('credit_limit').eq('id', row.credit_limit_group_id).abortSignal(signal).maybeSingle() : Promise.resolve({data:null,error:null}),
    ])
    for (const result of [groupResult, poolResult]) if (result.error) throw result.error
    const linked = (groupResult.data || []) as AccountRow[]
    const ids = new Set(linked.map(item => item.id))
    const balances = (balanceResult.data || []).filter(item => ids.has(item.id))
    return {account:row,balance:Number(balanceResult.data?.find(item=>item.id===id)?.balance || 0),transactions:(txResult.data || []) as TxRow[],linked,masterLimit:Number(poolResult.data?.credit_limit || row?.credit_limit || 0),jointAccepted:(memberResult.data || []).some(member=>member.status==='ACCEPTED'),linkedBalances:Object.fromEntries(balances.map(item=>[item.id,Number(item.balance || 0)])),linkedCreditUsed:balances.reduce((sum,item)=>sum+Math.max(0,-Number(item.balance || 0)),0)}
  },[id])
  const snapshot = usePageSnapshot(`account:${id}`,readAccount)
  const busy=snapshot.isLoading,load=snapshot.refresh,account=snapshot.data?.account,transactions=snapshot.data?.transactions || [],linked=snapshot.data?.linked || []
  const balance=snapshot.data?.balance || 0,masterLimit=snapshot.data?.masterLimit || 0,linkedCreditUsed=snapshot.data?.linkedCreditUsed || 0,linkedBalances=snapshot.data?.linkedBalances || {},jointAccepted=Boolean(snapshot.data?.jointAccepted)
  const thisMonth = useMemo(() => {
    const monthStart = indiaDateStartToIso(`${toIndiaDateInputValue().slice(0, 7)}-01`)
    const txs = transactions.filter(tx => tx.created_at >= monthStart)
    return txs.reduce((totals, tx) => {
      if (tx.to_account_id === id) totals.inflow += Number(tx.amount)
      if (tx.from_account_id === id) totals.outflow += Number(tx.amount) + Number(tx.fee_amount || 0)
      return totals
    }, { inflow: 0, outflow: 0 })
  }, [transactions, id])
  const billingCycle = useMemo(() => {
    const statementDay = Number(account?.statement_day || 0)
    if (!statementDay) return null
    const today = toIndiaDateInputValue()
    const [year, month, day] = today.split('-').map(Number)
    const statementDate = (targetYear: number, monthIndex: number) => {
      const lastDay = new Date(Date.UTC(targetYear, monthIndex + 1, 0)).getUTCDate()
      return new Date(Date.UTC(targetYear, monthIndex, Math.min(statementDay, lastDay)))
    }
    let latestStatement = statementDate(year, month - 1)
    if (day < latestStatement.getUTCDate()) latestStatement = statementDate(year, month - 2)
    const cycleStart = new Date(latestStatement.getTime() + 86400000).toISOString().slice(0, 10)
    const cycleTotals = transactions.filter(tx => tx.created_at >= indiaDateStartToIso(cycleStart)).reduce((totals, tx) => {
      if (tx.to_account_id === id) totals.inflow += Number(tx.amount)
      if (tx.from_account_id === id) totals.outflow += Number(tx.amount) + Number(tx.fee_amount || 0)
      return totals
    }, { inflow: 0, outflow: 0 })
    return { from: cycleStart, to: today, ...cycleTotals }
  }, [account?.statement_day, transactions, id])

  if (busy) return <div className="page-shell flex min-h-72 items-center justify-center"><Loader2 className="h-7 w-7 animate-spin text-[var(--brand-primary)]" /></div>
  if (!account) return <div className="page-shell"><PageHeader title="Account unavailable" description="This account is missing or you do not have access." icon={<Wallet />} /><Link to="/accounts" className="text-sm font-semibold text-[var(--brand-primary)]">Back to Accounts</Link></div>

  const isLiability = ['credit','credit_card','pay_later','loan'].includes(account.type)
  const isCredit = ['credit','credit_card','pay_later'].includes(account.type)
  const outstanding = Math.max(0, -balance)
  const limit = account.credit_limit_group_id ? masterLimit : Number(account.credit_limit || 0)
  const available = isCredit ? (account.credit_limit_group_id ? sharedCreditAvailable(limit,[-linkedCreditUsed]) : limit - outstanding) : 0
  const utilization = limit > 0 ? Math.max(0, ((limit - available) / limit) * 100) : 0
  const overLimit = isCredit && available < 0

  return <div className="page-shell mx-auto w-full max-w-5xl space-y-5 pb-24">
    <PageHeader title={account.name} description={[account.institution, account.card_network, account.last_four ? `••${account.last_four}` : null, account.type.replace(/_/g,' ')].filter(Boolean).join(' · ')} icon={isCredit ? <CreditCard className="text-[var(--brand-primary)]" /> : <Landmark className="text-[var(--brand-primary)]" />} />
    <div className="flex flex-wrap items-center gap-2">{jointAccepted && <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--brand-primary)]/10 px-3 py-1.5 text-xs font-semibold text-[var(--brand-primary)]"><Users className="h-3.5 w-3.5" />Joint account</span>}{account.owner_id === viewerId && account.secondary_owner_id && !jointAccepted && <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-500"><Users className="h-3.5 w-3.5" />Invitation pending</span>}{account.credit_limit_group_id && linked.length > 1 && <span className="rounded-full bg-[var(--brand-primary)]/10 px-3 py-1.5 text-xs font-semibold text-[var(--brand-primary)]">Shared Limit with {linked.filter(item => item.id !== account.id).map(item => item.name).join(', ')}</span>}{account.owner_id === viewerId && <button type="button" onClick={() => setEditing(true)} className="surface-button inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold"><Pencil className="h-4 w-4" />Edit account details</button>}<button type="button" onClick={() => setExpenseDraft({ type: 'expense', amount: '', feeAmount: '0', description: `Bank fee / interest · ${account.name}`, selectedAccount: account.id, targetAccount: '' })} className="surface-button inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold"><ReceiptText className="h-4 w-4" />Record deduction / fee</button></div>
    {account.type === 'loan' && <div className="flex flex-wrap items-center gap-3"><button type="button" className="surface-button inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold" onClick={() => setExpenseDraft({type:'transfer', amount:'', feeAmount:'0', description:`Loan repayment · ${account.name}`, selectedAccount:'', targetAccount:account.id})}><ArrowRightLeft className="h-4 w-4" />Record repayment</button><p className="text-xs text-[var(--muted)]">Use Calendar for a scheduled EMI so its installment is marked paid. For an extra repayment, enter principal and interest/fees together in the transaction form.</p></div>}
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Metric title={isLiability ? 'Outstanding' : 'Available balance'} value={money(isLiability ? outstanding : balance)} danger={isCredit ? overLimit : balance < 0} />
      {isCredit && <Metric title="Available credit" value={money(available)} danger={overLimit} />}
      <Metric title="This month in" value={money(thisMonth.inflow)} />
      <Metric title="This month out" value={money(thisMonth.outflow)} />
    </div>
    {isCredit && <section className="surface-panel rounded-2xl p-5"><div className="mb-2 flex justify-between gap-3 text-sm"><span className="font-semibold">{account.credit_limit_group_id ? 'Combined credit limit' : 'Credit limit'}</span><span className={overLimit ? 'font-semibold text-rose-500' : ''}>{overLimit && <strong className="mr-2 rounded-full bg-rose-500/15 px-2 py-1 text-[9px] uppercase">Over Limit</strong>}{<AnimatedNumber value={Number(available)} format={(_motionAmount) => money(_motionAmount)} />} available · {<AnimatedNumber value={Number(utilization)} format={(_motionAmount) => _motionAmount.toFixed(0)} />}% used</span></div><div className="h-2 overflow-hidden rounded-full bg-black/15"><div className={`h-full ${overLimit ? 'bg-rose-500' : 'bg-[var(--brand-primary)]'}`} style={{ width: `${Math.min(100, utilization)}%` }} /></div><p className="mt-2 text-xs text-[var(--muted)]">{<AnimatedNumber value={Number(limit)} format={(_motionAmount) => money(_motionAmount)} />} {account.credit_limit_group_id ? 'shared across linked cards' : 'total limit'} · This card: {<AnimatedNumber value={Number(outstanding)} format={(_motionAmount) => money(_motionAmount)} />} outstanding</p></section>}
    {isCredit && <section className="surface-panel rounded-2xl p-4 sm:p-5"><div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-bold">Billing cycle</h2><p className="mt-1 text-xs text-[var(--muted)]">{billingCycle ? `${formatIndiaDate(billingCycle.from)} – ${formatIndiaDate(billingCycle.to)} · statement day ${account.statement_day}` : 'Set a statement day in account details to calculate cycle activity.'}</p></div>{account.due_day && <span className="rounded-full bg-[var(--brand-primary)]/10 px-2.5 py-1 text-xs font-semibold text-[var(--brand-primary)]">Payment due day {account.due_day}</span>}</div>{billingCycle && <div className="mt-4 grid grid-cols-2 gap-3"><Metric title="Cycle inflow" value={money(billingCycle.inflow)} /><Metric title="Cycle outflow" value={money(billingCycle.outflow)} /></div>}</section>}
    {account.type === 'loan' && <section className="surface-panel rounded-2xl p-4 sm:p-5" aria-label="Loan terms"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold">Loan terms</h2><Link to="/calendar" className="text-sm font-semibold text-[var(--brand-primary)]">Calendar repayments</Link></div><dl className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-4">{[
      ['Original amount borrowed',account.loan_original_amount==null?'Not recorded':money(Number(account.loan_original_amount))],
      ['Loan start',account.loan_started_on?formatIndiaDate(account.loan_started_on):'Not recorded'],
      ['Maturity',account.loan_ends_on?formatIndiaDate(account.loan_ends_on):'Not recorded'],
      ['Total tenure',account.loan_tenure_months?`${account.loan_tenure_months} months`:'Not recorded'],
      ['Monthly EMI',account.loan_monthly_emi?money(Number(account.loan_monthly_emi)):'Not recorded'],
      ['Payment due',account.due_day?`Day ${account.due_day} each month`:'Not recorded'],
      ['Bill / statement',account.statement_day?`Day ${account.statement_day} each month`:'Not recorded'],
      ['Annual interest',account.loan_interest_rate==null?'Not recorded':`${Number(account.loan_interest_rate)}%${account.loan_interest_type==='flat'?' flat':account.loan_interest_type==='reducing'?' reducing balance':''}`],
    ].map(([label,value])=><div key={label}><dt className="text-xs text-[var(--muted)]">{label}</dt><dd className="mt-1 break-words text-sm font-semibold">{value}</dd></div>)}</dl><p className="mt-4 text-xs leading-5 text-[var(--muted)]">These are your lender's recorded terms. Interest is not estimated automatically. When paying, enter the lender's principal and charge breakdown so only principal reduces the outstanding loan.</p></section>}
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <section className="surface-panel min-w-0 rounded-2xl p-4 sm:p-5"><div className="mb-4 flex items-center justify-between"><h2 className="font-bold">Account ledger</h2><span className="text-xs text-[var(--muted)]">{transactions.length} recent entries</span></div><div className="space-y-2">
        {transactions.map(tx => { const incoming = tx.to_account_id === id; const transfer = Boolean(tx.to_account_id && tx.from_account_id); const Icon = transfer ? ArrowRightLeft : incoming ? ArrowDownLeft : ArrowUpRight; return <Link key={tx.id} to={tx.contact_id ? `/ledger?contact_id=${tx.contact_id}` : tx.tagged_profile_id ? `/ledger?profile_id=${tx.tagged_profile_id}` : '/ledger'} className="flex items-center gap-3 rounded-xl bg-[var(--surface)]/60 p-3"><span className="grid h-9 w-9 place-items-center rounded-full bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]"><Icon className="h-4 w-4" /></span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{tx.description || (transfer ? 'Transfer' : incoming ? 'Deposit' : 'Expense')}</span><span className="text-xs text-[var(--muted)]">{formatIndiaDate(tx.created_at)}</span></span><span className={`text-sm font-bold ${incoming ? 'text-emerald-500' : 'text-[var(--ink)]'}`}>{incoming ? '+' : '−'}{<AnimatedNumber value={Number(Number(tx.amount))} format={(_motionAmount) => money(_motionAmount)} />}</span></Link> })}
        {!transactions.length && <p className="py-8 text-center text-sm text-[var(--muted)]">No transactions recorded for this account yet.</p>}
      </div></section>
      <aside className="space-y-4"><section className="surface-panel rounded-2xl p-4"><h2 className="mb-3 flex items-center gap-2 font-bold"><Users className="h-4 w-4" />Account details</h2><dl className="space-y-3 text-sm">{[['Tracks from',formatIndiaDate(account.opening_date)],['Statement day',account.statement_day ? `Day ${account.statement_day}` : 'Not set'],['Due day',account.due_day ? `Day ${account.due_day}` : 'Not set']].map(([label,value])=><div key={label} className="flex justify-between gap-3"><dt className="text-[var(--muted)]">{label}</dt><dd className="text-right font-medium">{value}</dd></div>)}</dl>{account.notes && <p className="mt-4 border-t border-[var(--line)] pt-3 text-xs text-[var(--muted)]">{account.notes}</p>}</section>
      {linked.length > 1 && <section className="surface-panel rounded-2xl p-4"><h2 className="mb-2 font-bold">Shared credit pool</h2><p className="mb-3 text-xs text-[var(--muted)]">{<AnimatedNumber value={Number(limit)} format={(_motionAmount) => money(_motionAmount)} />} combined limit · {<AnimatedNumber value={Number(available)} format={(_motionAmount) => money(_motionAmount)} />} available</p>{linked.map(item=><Link key={item.id} to={`/accounts/${item.id}`} className="flex items-center justify-between gap-2 border-t border-[var(--line)] py-2 text-sm"><span className="flex min-w-0 items-center gap-2 truncate"><CreditCard className="h-4 w-4 shrink-0 text-[var(--brand-primary)]" />{item.name}{item.id===account.id && <span className="rounded-full bg-[var(--brand-primary)]/10 px-1.5 py-0.5 text-[9px] text-[var(--brand-primary)]">This card</span>}</span><span className="shrink-0 text-xs text-[var(--muted)]">{<AnimatedNumber value={Number(Math.max(0,-(linkedBalances[item.id] || 0)))} format={(_motionAmount) => money(_motionAmount)} />} used</span></Link>)}</section>}</aside>
    </div>
    <EditAccountModal isOpen={editing} onClose={() => setEditing(false)} onSuccess={() => { setEditing(false); void load() }} account={{ ...account, balance }} />
    <TransactionModal isOpen={!!expenseDraft} initialDraft={expenseDraft} onClose={() => { setExpenseDraft(null); void load() }} />
  </div>
}

function Metric({ title, value, danger = false }: { title: string; value: string; danger?: boolean }) { return <section className="surface-panel rounded-2xl p-4"><p className="text-xs text-[var(--muted)]">{title}</p><p className={`mt-1 truncate text-lg font-bold sm:text-xl ${danger ? 'text-rose-500' : ''}`}>{value}</p></section> }
