import React, { useState, useEffect, useCallback } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Wallet, Landmark, CreditCard, Plus, IndianRupee, Loader2, Pencil, Users, Check, ReceiptText } from 'lucide-react'
import { supabase } from '../lib/supabase'
import AddAccountModal from '../components/AddAccountModal'
import EditAccountModal from '../components/EditAccountModal' // <-- New Import
import AccountHealthControls from '../components/AccountHealthControls'
import { useOptionalFeatures } from '../lib/optionalFeatures'
import type { AccountHealthSetting } from '../lib/accountHealth'
import PageHeader from '../components/PageHeader'
import TransactionModal, { type TransactionDraft } from '../components/TransactionModal'
import { sharedCreditAvailable } from '../lib/accountRelations'

interface Account {
  id: string
  name: string
  type: 'bank' | 'cash' | 'credit_card' | 'pay_later' | string
  balance: number
  credit_limit: number
  owner_id?: string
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

export default function Accounts() {
  const [searchParams] = useSearchParams()
  const [accounts, setAccounts] = useState<Account[]>([])
  const [healthSettings, setHealthSettings] = useState<Record<string, AccountHealthSetting>>({})
  const [members, setMembers] = useState<AccountMember[]>([])
  const [pendingInvites, setPendingInvites] = useState<AccountMember[]>([])
  const [currentOwnerId, setCurrentOwnerId] = useState('')
  const [creditPools, setCreditPools] = useState<CreditPool[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [expenseDraft, setExpenseDraft] = useState<TransactionDraft | null>(null)
  const { flags } = useOptionalFeatures()
  
  // Modals state
  const [isAddModalOpen, setIsAddModalOpen] = useState(false)
  const [editingAccount, setEditingAccount] = useState<Account | null>(null)

  const fetchAccounts = useCallback(async () => {
    setIsLoading(true)
    try {
      // Fetch the account list, current balances and optional health settings in
      // parallel. Previously each extra summary waited for the preceding request.
      const [{ data: { user } }, accountResult, balanceResult, healthResult, memberResult, poolResult] = await Promise.all([
        supabase.auth.getUser(),
        supabase.from('accounts').select('id, owner_id, name, type, credit_limit, institution, card_network, credit_limit_group_id, opening_balance, opening_date, statement_day, due_day, notes, last_four').order('name'),
        supabase.from('account_balances').select('id, balance'),
        flags.account_health
          ? supabase.from('account_health_settings').select('account_id, minimum_balance, statement_day, due_day, show_notices')
          : Promise.resolve({ data: null, error: null }),
        supabase.from('account_members').select('id,account_id,profile_id,invited_by,status'),
        supabase.from('shared_credit_limit_groups').select('id,name,credit_limit'),
      ])
      const incoming = user ? await supabase.from('account_members').select('id,account_id,profile_id,invited_by,status').eq('profile_id', user.id).eq('status','PENDING') : { data: [] }
      setPendingInvites((incoming.data || []) as AccountMember[])
      setMembers((memberResult.data || []) as AccountMember[])
      setCreditPools((poolResult.data || []) as CreditPool[])

      const { data: accData, error: accError } = accountResult
      setCurrentOwnerId(user?.id || '')
      if (accError) throw accError
      if (!accData || accData.length === 0) {
        setAccounts([])
        setHealthSettings({})
        return
      }

      const balData = balanceResult.error ? [] : (balanceResult.data || [])
      if (balanceResult.error) console.warn('Account balances are temporarily unavailable')

      const merged = accData.map(acc => {
        const matchedBalance = balData.find(b => b.id === acc.id)
        return {
          ...acc,
          balance: matchedBalance ? Number(matchedBalance.balance) : 0,
          credit_limit: acc.credit_limit || 0
        }
      })
      
      setAccounts(merged)
      if (flags.account_health) {
        if (healthResult.error) throw healthResult.error
        const accountIds = new Set(merged.map(account => account.id))
        const settings = (healthResult.data || []).filter(row => accountIds.has(row.account_id))
        setHealthSettings(Object.fromEntries(settings.map(row => [row.account_id, row as AccountHealthSetting])))
      } else {
        setHealthSettings({})
      }
    } catch {
      console.error('Could not load accounts')
    } finally {
      setIsLoading(false)
    }
  }, [flags.account_health])

  useEffect(() => {
    const timer = window.setTimeout(() => { void fetchAccounts() }, 0)
    return () => window.clearTimeout(timer)
  }, [fetchAccounts])

  useEffect(() => {
    const refresh = () => { void fetchAccounts() }
    window.addEventListener('rr:financial-data-changed', refresh)
    return () => window.removeEventListener('rr:financial-data-changed', refresh)
  }, [fetchAccounts])

  useEffect(() => {
    const focusId = searchParams.get('focus')
    if (!focusId || isLoading) return
    const frame = window.requestAnimationFrame(() => {
      const target = document.getElementById(`account-${focusId}`)
      if (!target) return
      target.scrollIntoView({ behavior: 'smooth', block: 'center' })
      target.focus({ preventScroll: true })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [isLoading, searchParams, accounts])

  const liquidAccounts = accounts.filter(a => a.type === 'bank' || a.type === 'cash' || a.type === 'wallet')
  const creditAccounts = accounts.filter(a => a.type === 'credit' || a.type === 'credit_card' || a.type === 'pay_later')

  const totalLiquid = liquidAccounts.reduce((sum, acc) => sum + Number(acc.balance), 0)
  const totalDebt = creditAccounts.reduce((sum, acc) => sum + Math.abs(Number(acc.balance)), 0)
  const acceptInvite = async (invite: AccountMember) => {
    const { error } = await supabase.rpc('accept_account_invite', { p_account_member_id: invite.id })
    if (error) { console.error('Could not accept account invitation'); return }
    window.dispatchEvent(new Event('rr:financial-data-changed'))
    void fetchAccounts()
  }
  const accountJoint = (accountId: string) => members.some(member => member.account_id === accountId && member.status === 'ACCEPTED')
  const poolStats = (account: Account) => {
    if (!account.credit_limit_group_id) return { limit: Number(account.credit_limit || 0), available: Number(account.credit_limit || 0) - Math.max(0, -Number(account.balance)), utilization: Number(account.credit_limit || 0) > 0 ? Math.max(0, -Number(account.balance)) / Number(account.credit_limit) * 100 : 0, poolName: null as string | null }
    const pool = creditPools.find(item => item.id === account.credit_limit_group_id)
    const memberRows = accounts.filter(item => item.credit_limit_group_id === account.credit_limit_group_id)
    const limit = Number(pool?.credit_limit || account.credit_limit || 0)
    const used = memberRows.reduce((total, item) => total + Math.max(0, -Number(item.balance)), 0)
    return { limit, available: sharedCreditAvailable(limit, memberRows.map(item => Number(item.balance))), utilization: limit > 0 ? Math.min(100, used / limit * 100) : 0, poolName: pool?.name || 'Shared credit pool' }
  }
  const openDeduction = (account: Account) => setExpenseDraft({ type: 'expense', amount: '', feeAmount: '0', description: `Bank fee / interest · ${account.name}`, selectedAccount: account.id, targetAccount: '' })

  return (
    <div className="page-shell w-full max-w-5xl mx-auto animate-in fade-in duration-300 pb-32">
      
      <PageHeader title="Accounts" description="Manage your balances and credit limits" icon={<Wallet className="text-indigo-400" />} action={<button
          onClick={() => setIsAddModalOpen(true)}
          className="flex w-full items-center justify-center rounded-xl bg-indigo-500 px-4 py-3 font-bold text-white transition-all hover:bg-indigo-400 sm:w-auto sm:py-2"
        >
          <Plus className="w-4 h-4 mr-2" /> Add Account
        </button>} />

      {isLoading ? (
        <div className="flex justify-center py-20">
          <Loader2 className="w-8 h-8 text-indigo-500 animate-spin" />
        </div>
      ) : (
        <div className="space-y-10">
          {pendingInvites.length > 0 && <section className="surface-panel rounded-2xl border border-[var(--brand-primary)]/30 p-4"><h2 className="mb-3 flex items-center gap-2 font-bold"><Users className="h-4 w-4 text-[var(--brand-primary)]" />Joint account invitations</h2><div className="space-y-2">{pendingInvites.map(invite => <div key={invite.id} className="flex items-center justify-between gap-3 rounded-xl bg-[var(--surface)]/60 p-3"><div><p className="text-sm font-semibold">Shared account invitation</p><p className="text-xs text-[var(--muted)]">Account reference · {invite.account_id.slice(0, 8)}</p></div><button type="button" onClick={() => void acceptInvite(invite)} className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--brand-primary)] px-3 py-2 text-xs font-bold text-white"><Check className="h-3.5 w-3.5" />Accept</button></div>)}</div></section>}
          
          {/* LIQUID ASSETS */}
          <section>
            <div className="flex items-center justify-between mb-4 border-b border-white/10 pb-2">
              <h2 className="text-xl font-bold text-slate-200">Liquid Assets</h2>
              <span className="text-emerald-400 font-bold tracking-wider">
                ₹{totalLiquid.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </span>
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {liquidAccounts.map(acc => (
                <div id={`account-${acc.id}`} tabIndex={-1} key={acc.id} className={`surface-panel p-5 rounded-2xl transition-colors group ${searchParams.get('focus') === acc.id ? 'ring-2 ring-[var(--brand-primary)] ring-offset-2 ring-offset-[var(--canvas)]' : ''}`}>
                  <div className="flex items-center justify-between mb-4">
                    <div className="p-3 rounded-full bg-indigo-500/20">
                  {acc.type === 'bank' ? <Landmark className="w-5 h-5 text-indigo-400" /> : <Wallet className="w-5 h-5 text-emerald-400" />}
                    </div>
                    
                    <div className="flex items-center space-x-2">
                      <span className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider bg-black/40 text-slate-400 rounded-md">
                        {acc.type === 'cash' ? 'Cash in Hand' : acc.type === 'pay_later' ? 'Pay Later' : acc.type.replace('_', ' ')}
                      </span>
                      {/* NEW EDIT BUTTON */}
                      {acc.owner_id === currentOwnerId && <button
                        onClick={() => setEditingAccount(acc)}
                        aria-label={`Edit ${acc.name}`}
                        title={`Edit ${acc.name}`}
                        className="p-2 text-slate-500 hover:text-white hover:bg-white/10 rounded-md transition-all sm:opacity-0 sm:group-hover:opacity-100"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>}
                    </div>
                  </div>
                  
                  <h3 className="mb-1 font-medium text-slate-300"><Link to={`/accounts/${acc.id}`} className="hover:text-[var(--brand-primary)]">{acc.name}</Link>{accountJoint(acc.id) && <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-[var(--brand-primary)]/12 px-2 py-0.5 text-[9px] font-bold uppercase text-[var(--brand-primary)]"><Users className="h-3 w-3" />Joint</span>}</h3>
              {(acc.institution || acc.card_network || acc.last_four) && <p className="mb-2 text-xs text-[var(--muted)]">{[acc.institution,acc.card_network,acc.last_four ? `••${acc.last_four}` : null].filter(Boolean).join(' · ')}</p>}
                  <div className="flex items-center text-2xl font-black">
                    <IndianRupee className="w-5 h-5 text-white/50 mr-1" />
                    <span className={Number(acc.balance) < 0 ? 'text-rose-400' : 'text-emerald-400'}>
                      {Number(acc.balance).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                  <button type="button" onClick={() => openDeduction(acc)} className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-[var(--line)] px-2.5 py-1.5 text-xs font-semibold text-[var(--muted)] hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"><ReceiptText className="h-3.5 w-3.5" />Record deduction / fee</button>
                  {flags.account_health && <AccountHealthControls accountId={acc.id} accountType={acc.type} balance={Number(acc.balance)} setting={healthSettings[acc.id]} onSaved={() => void fetchAccounts()} />}
                </div>
              ))}
              {liquidAccounts.length === 0 && <p className="text-slate-500 text-sm">No liquid accounts found.</p>}
            </div>
          </section>

          {/* CREDIT CARDS */}
          <section>
            <div className="flex items-center justify-between mb-4 border-b border-white/10 pb-2">
              <h2 className="text-xl font-bold text-slate-200">Credit & Pay Later</h2>
              <span className="text-rose-400 font-bold tracking-wider">
                - ₹{totalDebt.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {creditAccounts.map(acc => {
                const stats = poolStats(acc)
                const limit = stats.limit || 1
                const debt = Math.abs(Number(acc.balance))
                const available = stats.available
                const utilization = stats.utilization
                
                let barColor = 'bg-emerald-500'
                if (utilization > 50) barColor = 'bg-amber-500'
                if (utilization > 85) barColor = 'bg-rose-500'

                return (
                  <div id={`account-${acc.id}`} tabIndex={-1} key={acc.id} className={`surface-panel p-5 rounded-2xl relative overflow-hidden group ${searchParams.get('focus') === acc.id ? 'ring-2 ring-[var(--brand-primary)] ring-offset-2 ring-offset-[var(--canvas)]' : ''}`}>
                    <CreditCard className="absolute -right-6 -bottom-6 w-32 h-32 text-white/5 -rotate-12 pointer-events-none" />
                    
                    <div className="relative z-10">
                      <div className="flex items-center justify-between mb-6">
                        <div className="flex items-center space-x-3">
                          <div className="p-2 rounded-lg bg-rose-500/20 border border-rose-500/20">
                            <CreditCard className="w-5 h-5 text-rose-400" />
                          </div>
                          <div><h3 className="font-bold text-slate-200 text-lg"><Link to={`/accounts/${acc.id}`} className="hover:text-[var(--brand-primary)]">{acc.name}</Link></h3>{accountJoint(acc.id) && <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase text-[var(--brand-primary)]"><Users className="h-3 w-3" />Joint</span>}</div>
                        </div>
                        {/* NEW EDIT BUTTON */}
                        {acc.owner_id === currentOwnerId && <button
                          onClick={() => setEditingAccount(acc)}
                          aria-label={`Edit ${acc.name}`}
                          title={`Edit ${acc.name}`}
                          className="p-2 text-slate-500 hover:text-white hover:bg-white/10 rounded-lg transition-all sm:opacity-0 sm:group-hover:opacity-100 z-20"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>}
                      </div>

                      <div className="grid grid-cols-2 gap-4 mb-4">
                        <div>
                          <p className="text-xs text-slate-400 uppercase tracking-wider mb-1">Outstanding</p>
                          <p className="text-xl font-black text-rose-400">
                            ₹{debt.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-xs text-slate-400 uppercase tracking-wider mb-1">Available</p>
                          <p className={`text-xl font-black ${available < 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                            ₹{available.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                          </p>
                        </div>
                      </div>
                      {stats.poolName && <p className="mt-2 text-[10px] font-semibold text-[var(--brand-primary)]">Shared Limit · {stats.poolName}</p>}
                      <p className="mt-1 text-[10px] text-slate-400">Individual card spend: ₹{debt.toLocaleString('en-IN',{minimumFractionDigits:2})}</p>
                      <button type="button" onClick={() => openDeduction(acc)} className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-xs font-semibold text-slate-400 hover:text-[var(--brand-primary)]"><ReceiptText className="h-3.5 w-3.5" />Record fee / interest</button>

                      <div className="space-y-1.5 mt-4">
                        <div className="flex justify-between text-xs text-slate-400 font-medium">
                          <span>Limit: ₹{limit.toLocaleString('en-IN')}</span>
                          <span>{utilization.toFixed(1)}% Utilized</span>
                        </div>
                        <div className="h-2 w-full bg-black/40 rounded-full overflow-hidden">
                          <div className={`h-full ${barColor} transition-all duration-1000 ease-out`} style={{ width: `${utilization}%` }} />
                        </div>
                      </div>
                      {flags.account_health && <AccountHealthControls accountId={acc.id} accountType={acc.type} balance={Number(acc.balance)} setting={healthSettings[acc.id]} onSaved={() => void fetchAccounts()} />}
                    </div>
                  </div>
                )
              })}
              {creditAccounts.length === 0 && <p className="text-slate-500 text-sm">No credit or Pay Later accounts logged.</p>}
            </div>
          </section>

        </div>
      )}

      {/* Modals */}
      <AddAccountModal 
        isOpen={isAddModalOpen} 
        onClose={() => setIsAddModalOpen(false)} 
        onSuccess={fetchAccounts} 
      />
      
      <EditAccountModal
        isOpen={!!editingAccount}
        onClose={() => setEditingAccount(null)}
        onSuccess={() => { setEditingAccount(null); fetchAccounts(); }}
        account={editingAccount}
      />
      <TransactionModal isOpen={!!expenseDraft} onClose={() => { setExpenseDraft(null); void fetchAccounts() }} initialDraft={expenseDraft} />
    </div>
  )
}
