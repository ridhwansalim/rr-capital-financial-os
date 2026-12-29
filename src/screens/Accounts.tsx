import AppSelect from '../components/ui/AppSelect'
import '../styles/vault-detail.css'
import AnimatedNumber from '../components/motion/AnimatedNumber'
import React, { useState, useEffect, useCallback, useRef, type CSSProperties } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { Wallet, Landmark, CreditCard, Plus, Loader2, Pencil, Users, ReceiptText, Search, X, ChevronDown, Layers } from 'lucide-react'
import { supabase } from '../lib/supabase'
import AddAccountModal from '../components/AddAccountModal'
import EditAccountModal from '../components/EditAccountModal'
import AccountHealthControls from '../components/AccountHealthControls'
import { useOptionalFeatures } from '../lib/optionalFeatures'
import type { AccountHealthSetting } from '../lib/accountHealth'
import PageHeader from '../components/PageHeader'
import TransactionModal, { type TransactionDraft } from '../components/TransactionModal'
import { sharedCreditAvailable } from '../lib/accountRelations'
import { formatINR } from '../lib/formatCurrency'
import JointAccountInvitations from '../components/JointAccountInvitations'
import MaskedVaultBalance from '../components/MaskedVaultBalance'
import { VaultBalanceStatus, VaultBalanceVisibilityProvider } from '../components/VaultBalanceVisibility'
import { useSavingsVaults } from '../hooks/useSavingsVaults'
import type { LoanTerms } from '../lib/loanTerms'
import { usePageOwnerId, usePageSnapshot } from '../lib/pageData'
import '../styles/accounts.css'

/** Lets accounts.css shrink only the amounts that are too long for their space. */
const amountFit = (value: number) => ({ '--amount-chars': formatINR(value).length }) as CSSProperties

interface Account extends LoanTerms {
  id: string
  name: string
  type: 'bank' | 'cash' | 'credit_card' | 'pay_later' | string
  balance: number
  credit_limit: number
  owner_id?: string
  secondary_owner_id?: string | null
  institution?: string | null
  card_network?: string | null
  credit_limit_group_id?: string | null
  opening_balance?: number
  opening_date?: string
  statement_day?: number | null
  due_day?: number | null
  notes?: string | null
  last_four?: string | null
}
type AccountMember = { id: string; account_id: string; profile_id: string; invited_by: string; status: string }
type CreditPool = { id: string; name: string; credit_limit: number }
type AccountFilter = 'all' | 'bank' | 'cash' | 'wallet' | 'credit' | 'pay_later' | 'loan'

export default function Accounts() {
  const [searchParams] = useSearchParams()
  const location = useLocation()
  const currentOwnerId = usePageOwnerId() || ''
  const [expenseDraft, setExpenseDraft] = useState<TransactionDraft | null>(null)
  const { flags, loading: flagsLoading } = useOptionalFeatures()
  const { vaults } = useSavingsVaults()
  
  // Modals state
  const [isAddModalOpen, setIsAddModalOpen] = useState(false)
  const [editingAccount, setEditingAccount] = useState<Account | null>(null)
  const [query, setQuery] = useState('')
  const [accountFilter, setAccountFilter] = useState<AccountFilter>('all')
  const focusedAccount = useRef<string | null>(null)

  const loadAccounts = useCallback(async () => {
    const [accountResult, balanceResult, healthResult, memberResult, poolResult] = await Promise.all([
      supabase.from('accounts').select('id, owner_id, secondary_owner_id, name, type, credit_limit, institution, card_network, credit_limit_group_id, opening_balance, opening_date, statement_day, due_day, notes, last_four, loan_original_amount, loan_started_on, loan_ends_on, loan_tenure_months, loan_monthly_emi, loan_interest_rate, loan_interest_type').order('name'),
      supabase.from('account_balances').select('id, balance'),
      flags.account_health ? supabase.from('account_health_settings').select('account_id, minimum_balance, statement_day, due_day, show_notices') : Promise.resolve({data:[],error:null}),
      supabase.from('account_members').select('id,account_id,profile_id,invited_by,status'),
      supabase.from('shared_credit_limit_groups').select('id,name,credit_limit'),
    ])
    for(const result of [accountResult,balanceResult,healthResult,memberResult,poolResult]) if(result.error) throw result.error
    const balances = new Map((balanceResult.data || []).map(row => [row.id,Number(row.balance)]))
    const accounts = (accountResult.data || []).map(account => ({...account,balance:balances.get(account.id) ?? 0,credit_limit:account.credit_limit || 0})) as Account[]
    const participantIds = [...new Set(accounts.filter(account=>account.secondary_owner_id).flatMap(account=>[account.owner_id,account.secondary_owner_id]).filter((id):id is string=>Boolean(id)&&id!==currentOwnerId))]
    let profileLabels:Record<string,string>={}
    if(participantIds.length){
      const labels=await supabase.rpc('profile_labels',{p_profile_ids:participantIds})
      if(labels.error) throw labels.error
      profileLabels=Object.fromEntries(((labels.data || []) as {id:string;full_name:string|null;username:string|null}[]).map(row=>[row.id,row.full_name || row.username || 'RR Capital member']))
    }
    const ids=new Set(accounts.map(account=>account.id))
    return {accounts,profileLabels,members:(memberResult.data || []) as AccountMember[],creditPools:(poolResult.data || []) as CreditPool[],healthSettings:Object.fromEntries((healthResult.data || []).filter(row=>ids.has(row.account_id)).map(row=>[row.account_id,row as AccountHealthSetting]))}
  },[currentOwnerId,flags.account_health])
  const {data,isLoading,refresh:fetchAccounts}=usePageSnapshot(`accounts:${Boolean(flags.account_health)}`,loadAccounts,!flagsLoading)
  const accounts=data?.accounts || [],healthSettings=data?.healthSettings || {},members=data?.members || [],profileLabels=data?.profileLabels || {},creditPools=data?.creditPools || []

  const focusId = searchParams.get('focus')
  useEffect(() => { if (focusId) { focusedAccount.current = null; setQuery(''); setAccountFilter('all') } }, [focusId, location.key])
  useEffect(() => {
    if (!focusId || isLoading || focusedAccount.current === focusId) return
    const frame = requestAnimationFrame(() => {
      const target = document.getElementById(`account-${focusId}`)
      if (!target) return
      focusedAccount.current = focusId
      target.scrollIntoView({ behavior: 'smooth', block: 'center' })
      target.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [focusId, location.key, isLoading, accounts, query, accountFilter])

  const liquidAccounts = accounts.filter(a => ['bank', 'cash', 'wallet'].includes(a.type))
  const creditAccounts = accounts.filter(a => ['credit', 'credit_card', 'pay_later'].includes(a.type))
  const loanAccounts = accounts.filter(a => a.type === 'loan')
  const grossLiquid = liquidAccounts.reduce((sum, acc) => sum + Math.max(0, Number(acc.balance)), 0)
  const totalLiquid = grossLiquid
  const totalDebt = creditAccounts.reduce((sum, acc) => sum + Math.max(0, -Number(acc.balance)), 0)
  const accountJoint = (account: Account) => members.some(member => member.account_id === account.id && member.status === 'ACCEPTED')
  const accountInvitePending = (account: Account) => Boolean(account.secondary_owner_id) && members.some(member => member.account_id === account.id && member.profile_id === account.secondary_owner_id && member.status === 'PENDING')
  const accountJointLabel = (account: Account) => {
    if (account.secondary_owner_id) {
      const otherOwnerId = account.owner_id === currentOwnerId ? account.secondary_owner_id : account.owner_id
      return `${accountInvitePending(account) ? 'Invite pending' : 'Joint'} · ${profileLabels[otherOwnerId || ''] || 'co-owner'}`
    }
    return accountJoint(account) ? 'Joint account' : ''
  }
  const normalizedQuery = query.trim().toLocaleLowerCase()
  const filtering = Boolean(normalizedQuery || accountFilter !== 'all')
  const matchesAccount = (account: Account) => {
    const matchesType = accountFilter === 'all' || (accountFilter === 'credit' ? ['credit', 'credit_card'].includes(account.type) : account.type === accountFilter)
    const poolName = creditPools.find(pool => pool.id === account.credit_limit_group_id)?.name
    return matchesType && (!normalizedQuery || [account.name, account.institution, account.card_network, account.last_four, accountJointLabel(account), poolName].filter(Boolean).join(' ').toLocaleLowerCase().includes(normalizedQuery))
  }
  const visibleAccounts = accounts.filter(matchesAccount)
  const visibleIds = new Set(visibleAccounts.map(account => account.id))
  const visibleLiquid = liquidAccounts.filter(account => visibleIds.has(account.id))
  const visibleStandaloneCredit = creditAccounts.filter(account => !account.credit_limit_group_id && visibleIds.has(account.id))
  // Always calculate the pool from all visible-to-owner rows, before applying
  // display filters. Searching for one member must not inflate shared credit.
  const poolIds = [...new Set(creditAccounts.flatMap(account => account.credit_limit_group_id ? [account.credit_limit_group_id] : []))]
  const pools = poolIds.map(id => {
    const allMembers = creditAccounts.filter(account => account.credit_limit_group_id === id)
    const pool = creditPools.find(item => item.id === id)
    const limit = Number(pool?.credit_limit || allMembers[0]?.credit_limit || 0)
    const used = allMembers.reduce((sum, account) => sum + Math.max(0, -Number(account.balance)), 0)
    return { id, name: pool?.name || 'Shared credit pool', allMembers, shown: allMembers.filter(account => visibleIds.has(account.id)), limit, used, available: sharedCreditAvailable(limit, allMembers.map(account => Number(account.balance))), utilization: limit > 0 ? used / limit * 100 : 0 }
  }).filter(pool => pool.shown.length)
  const clearFilters = () => { setQuery(''); setAccountFilter('all') }
  const openDeduction = (account: Account) => setExpenseDraft({ type: 'expense', amount: '', feeAmount: '0', description: `Bank fee / interest · ${account.name}`, selectedAccount: account.id, targetAccount: '' })

  const utilizationBar = (limit: number, utilization: number, available: number, shared = false) => <div className="accounts-utilization">
    <div className="accounts-utilization-labels"><span>{shared ? 'Pool utilization' : <>Limit <AnimatedNumber value={limit} format={formatINR} /></>}</span><span><AnimatedNumber value={utilization} format={value => `${value.toFixed(1)}%`} /> used</span></div>
    <div className="accounts-utilization-track" role="progressbar" aria-label="Credit limit used" aria-valuenow={Math.round(Math.min(100, Math.max(0, utilization)))} aria-valuemin={0} aria-valuemax={100} aria-valuetext={`${utilization.toFixed(1)}% used${available < 0 ? ', over limit' : ''}`}>
      <div className={available < 0 || utilization > 85 ? 'is-danger' : utilization > 50 ? 'is-warning' : ''} style={{ width: `${Math.min(100, Math.max(0, utilization))}%` }} />
    </div>
  </div>

  const renderCard = (account: Account, kind: 'liquid' | 'credit' | 'linked' | 'loan') => {
    const credit = kind !== 'liquid'
    const outstanding = Math.max(0, -Number(account.balance))
    const available = Number(account.credit_limit || 0) - Math.max(0, -Number(account.balance))
    const utilization = account.credit_limit > 0 ? Math.max(0, -Number(account.balance)) / account.credit_limit * 100 : 0
    const metadata = [account.institution, account.card_network, account.last_four ? `••${account.last_four}` : null].filter(Boolean).join(' · ')
    const typeLabel = account.type === 'cash' ? 'Cash in Hand' : account.type === 'pay_later' ? 'Pay Later' : ['credit', 'credit_card'].includes(account.type) ? 'Credit card' : account.type.replace(/_/g, ' ')
    const feeAction = <button type="button" onClick={() => openDeduction(account)} className="accounts-card-action" aria-label={credit ? 'Record fee / interest' : 'Record deduction / fee'}><ReceiptText aria-hidden="true" />{credit ? 'Fee / interest' : 'Deduction / fee'}</button>
    return <article key={account.id} id={`account-${account.id}`} tabIndex={-1} aria-labelledby={`account-title-${account.id}`} className={`surface-panel accounts-card accounts-card--${kind}${focusId === account.id ? ' is-focused' : ''}`}>
      <div className="accounts-card-top"><span className={`accounts-card-icon${!credit && account.type !== 'bank' ? ' is-cash' : ''}`}>{credit ? <CreditCard aria-hidden="true" /> : account.type === 'bank' ? <Landmark aria-hidden="true" /> : <Wallet aria-hidden="true" />}</span><span className="accounts-type-badge">{typeLabel}</span>{account.owner_id === currentOwnerId && <button type="button" onClick={() => setEditingAccount(account)} className="accounts-edit" aria-label={`Edit ${account.name}`} title={`Edit ${account.name}`}><Pencil aria-hidden="true" /></button>}</div>
      <div className="accounts-card-identity"><h3 id={`account-title-${account.id}`}><Link to={`/accounts/${account.id}`} title={account.name}>{account.name}</Link></h3>{metadata && <p className="accounts-card-metadata" title={metadata}>{metadata}</p>}</div>
      <div className="accounts-joint-slot">{(accountJoint(account) || accountInvitePending(account)) && <span className={`accounts-joint-badge${accountInvitePending(account) ? ' is-pending' : ''}`} title={accountJointLabel(account)}><Users aria-hidden="true" />{accountJointLabel(account)}</span>}</div>
      <div className={`accounts-card-values${kind !== 'credit' ? ' accounts-card-values--single' : ''}`}>
        <div><span className="accounts-value-label">{kind === 'linked' ? 'This card outstanding' : credit ? 'Outstanding' : 'Balance'}</span><strong className={`accounts-money ${credit || Number(account.balance) < 0 ? 'is-negative' : 'is-positive'}`} style={amountFit(credit ? outstanding : Number(account.balance))}><AnimatedNumber value={credit ? outstanding : Number(account.balance)} format={formatINR} /></strong></div>
        {kind === 'credit' && <div><span className="accounts-value-label">Available credit</span><strong className={`accounts-money ${available < 0 ? 'is-negative' : 'is-positive'}`} style={amountFit(available)}><AnimatedNumber value={available} format={formatINR} /></strong></div>}
      </div>
      {kind === 'credit' && <><div className="accounts-warning-slot">{available < 0 && <span className="accounts-warning-badge">Over limit</span>}</div>{utilizationBar(Number(account.credit_limit || 0), utilization, available)}</>}
      <div className="accounts-card-footer">{flags.account_health ? <AccountHealthControls accountId={account.id} accountType={account.type} balance={Number(account.balance)} setting={healthSettings[account.id]} onSaved={() => void fetchAccounts()} leadingAction={feeAction} /> : <div className="accounts-card-actions">{feeAction}</div>}</div>
    </article>
  }

  return <div className="page-shell accounts-page w-full max-w-5xl mx-auto pb-32">
    <PageHeader actionInToolbar title="Accounts" description="Manage your balances and credit limits" icon={<Wallet className="text-[var(--brand-primary)]" />} action={<button type="button" onClick={() => setIsAddModalOpen(true)} className="flex w-full items-center justify-center rounded-xl bg-indigo-500 px-4 py-3 font-bold text-white transition-all hover:bg-indigo-400 sm:w-auto sm:py-2"><Plus className="w-4 h-4 mr-2" />Add Account</button>} />
    <div className="accounts-toolbar" role="search" aria-label="Find accounts"><div className="accounts-search"><Search aria-hidden="true" /><input type="search" value={query} onChange={event => setQuery(event.target.value)} aria-label="Search accounts" placeholder="Search accounts" />{query && <button type="button" onClick={() => setQuery('')} aria-label="Clear account search"><X aria-hidden="true" /></button>}</div><div className="accounts-filter"><AppSelect aria-label="Account type filter" value={accountFilter} onChange={event => setAccountFilter(event.target.value as AccountFilter)}><option value="all">All types</option><option value="bank">Bank</option><option value="cash">Cash</option><option value="wallet">Wallet</option><option value="credit">Credit cards</option><option value="pay_later">Pay Later</option><option value="loan">Loans</option></AppSelect><ChevronDown aria-hidden="true" /></div></div>
    {!isLoading && <div className="accounts-results"><span role="status" aria-live="polite">{filtering ? `${visibleAccounts.length} of ${accounts.length} accounts` : `${accounts.length} accounts`}</span>{filtering && <><span className="accounts-total-note">Section totals include all accounts</span><button type="button" onClick={clearFilters}>Clear filters</button></>}</div>}
    {isLoading ? <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 text-[var(--brand-primary)] animate-spin" /></div> : <div className="accounts-sections">
      <JointAccountInvitations />
      {filtering && !visibleAccounts.length && <div className="accounts-empty"><Search aria-hidden="true" /><h2>No matching accounts</h2><p>Try an account name, bank, last four digits, or another type.</p><button type="button" onClick={clearFilters}>Clear filters</button></div>}
      {(!filtering || visibleLiquid.length > 0) && <section aria-labelledby="accounts-liquid-title"><header className="accounts-section-heading"><div><h2 id="accounts-liquid-title">Bank, cash &amp; wallets</h2><p>Account balances only. Savings vaults are listed separately below.</p></div><strong className="accounts-section-total is-positive" title="Total across all liquid accounts, including accounts hidden by filters"><AnimatedNumber value={totalLiquid} format={formatINR} /></strong></header><div className="accounts-card-grid accounts-card-grid--liquid">{visibleLiquid.map(account => renderCard(account, 'liquid'))}{!liquidAccounts.length && <p className="accounts-empty-copy">No liquid accounts found.</p>}</div></section>}
      {!filtering && <VaultBalanceVisibilityProvider ownerId={currentOwnerId}><section aria-labelledby="accounts-vaults-title"><header className="accounts-section-heading accounts-section-heading--vaults"><div><h2 id="accounts-vaults-title">Savings Vaults</h2><p>Balances stay masked until verified or revealed.</p></div><div className="vault-heading-actions"><VaultBalanceStatus /><Link to="/vaults" className="accounts-manage-vaults">Manage vaults</Link></div></header>{vaults.length ? <div className="accounts-vault-grid">{vaults.map(vault => <article key={vault.id} className="vault-summary-card surface-panel rounded-2xl border border-[var(--line)] p-4"><div className="flex items-center justify-between gap-2"><h3 className="min-w-0 truncate font-semibold text-[var(--ink)]"><Link className="vault-card-link" to={`/vaults/${vault.id}`} aria-label={`Open ${vault.name}`}>{vault.name}</Link></h3><span className="rounded-full bg-emerald-500/10 px-2 py-1 text-[9px] font-bold uppercase text-emerald-600">{vault.exclude_from_liquidity ? 'Reserved' : 'Spendable'}</span></div><div className="mt-3 flex items-center justify-between gap-2 text-sm"><span className="text-xs text-[var(--muted)]">Saved</span><MaskedVaultBalance amount={vault.current_balance} ownerId={vault.user_id} className="font-bold text-[var(--ink)]" /></div>{vault.target_amount > 0 && <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--line)]"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${Math.min(100, vault.current_balance / vault.target_amount * 100)}%` }} /></div>}</article>)}</div> : <p className="accounts-empty-copy">No savings vaults yet. Create one to earmark money for a goal.</p>}</section></VaultBalanceVisibilityProvider>}
      {(!filtering || visibleStandaloneCredit.length > 0 || pools.length > 0) && <section aria-labelledby="accounts-credit-title"><header className="accounts-section-heading"><div><h2 id="accounts-credit-title">Credit & Pay Later</h2><p>Individual balances and shared credit pools.</p></div><strong className="accounts-section-total is-negative" title="Total across all credit and Pay Later accounts, including accounts hidden by filters"><AnimatedNumber value={-totalDebt} format={formatINR} /></strong></header>
        {!!visibleStandaloneCredit.length && <div className="accounts-card-grid accounts-card-grid--credit">{visibleStandaloneCredit.map(account => renderCard(account, 'credit'))}</div>}
        <div className="accounts-pools">{pools.map(pool => <article key={pool.id} className="surface-panel accounts-credit-pool" aria-labelledby={`pool-title-${pool.id}`} data-credit-pool={pool.id}><header className="accounts-pool-header"><span className="accounts-card-icon"><Layers aria-hidden="true" /></span><div><span className="accounts-value-label">Shared credit pool</span><h3 id={`pool-title-${pool.id}`}>{pool.name}</h3></div><span className="accounts-type-badge">{pool.allMembers.length} {pool.allMembers.length === 1 ? 'card' : 'cards'}</span></header>
          <dl className="accounts-pool-metrics"><div><dt>Combined limit</dt><dd style={amountFit(pool.limit)}><AnimatedNumber value={pool.limit} format={formatINR} /></dd></div><div><dt>Pool outstanding</dt><dd className="is-negative" style={amountFit(pool.used)}><AnimatedNumber value={pool.used} format={formatINR} /></dd></div><div className="accounts-shared-available"><dt>Shared available {pool.available < 0 && <span className="accounts-warning-badge">Over limit</span>}</dt><dd className={pool.available < 0 ? 'is-negative' : 'is-positive'} style={amountFit(pool.available)}><AnimatedNumber value={pool.available} format={formatINR} /></dd></div></dl>
          {utilizationBar(pool.limit, pool.utilization, pool.available, true)}
          <div className="accounts-pool-members-heading"><h4>Linked cards</h4>{pool.shown.length !== pool.allMembers.length && <p>{pool.shown.length} of {pool.allMembers.length} shown · pool totals include all linked cards</p>}</div><div className="accounts-card-grid accounts-card-grid--linked">{pool.shown.map(account => renderCard(account, 'linked'))}</div>
        </article>)}</div>
        {!creditAccounts.length && <p className="accounts-empty-copy">No credit or Pay Later accounts logged.</p>}
      </section>}
      {(!filtering || loanAccounts.some(matchesAccount)) && <section aria-labelledby="accounts-loans-title"><header className="accounts-section-heading"><div><h2 id="accounts-loans-title">Loans</h2><p>Outstanding borrowing from banks and other lenders.</p></div><strong className="accounts-section-total is-negative"><AnimatedNumber value={-loanAccounts.reduce((sum, account) => sum + Math.max(0, -Number(account.balance)), 0)} format={formatINR} /></strong></header><div className="accounts-card-grid accounts-card-grid--credit">{loanAccounts.filter(matchesAccount).map(account => renderCard(account, 'loan'))}</div>{!loanAccounts.length && <p className="accounts-empty-copy">No loan accounts yet.</p>}</section>}
    </div>}
    <AddAccountModal isOpen={isAddModalOpen} onClose={() => setIsAddModalOpen(false)} onSuccess={fetchAccounts} />
    <EditAccountModal isOpen={!!editingAccount} onClose={() => setEditingAccount(null)} onSuccess={() => { setEditingAccount(null); void fetchAccounts() }} account={editingAccount} />
    <TransactionModal isOpen={!!expenseDraft} onClose={() => { setExpenseDraft(null); void fetchAccounts() }} initialDraft={expenseDraft} />
  </div>
}

