import AppSelect from './ui/AppSelect'
import ModalChangeText from './ui/ModalChangeText'
import DropdownPanel from './ui/DropdownPanel'
import DateInput from './ui/DateInput'
import React, { useState, useEffect, useRef } from 'react'
import { X, IndianRupee, Loader2, ChevronDown, Plus } from 'lucide-react'
import LiquidSwitch from './ui/LiquidSwitch'
import AddAccountModal from './AddAccountModal'
import { supabase } from '../lib/supabase'
import { indiaDateInputToIso, isDateBeforeOpeningDate, toIndiaDateInputValue } from '../lib/financeDate'
import { safeCaughtErrorMessage } from '../lib/safeErrorMessages'
import { formatINR } from '../lib/formatCurrency'
import FinancialModal from './ui/FinancialModal'
import LiquidGlassSwitcher from './ui/LiquidGlassSwitcher'
import { liquidGlassItemProps } from './ui/liquidGlassSwitcherItem'

interface AddDebtModalProps {
  isOpen: boolean
  onClose: () => void
}

interface SearchEntity {
  id: string
  name: string
  subtitle: string
  type: 'profile' | 'contact'
}

interface Account {
  id: string
  name: string
  balance: number
  opening_date?: string
}

interface FundingRow {
  key: string
  accountId: string
  amount: string
}

export default function AddDebtModal({ isOpen, onClose }: AddDebtModalProps) {
  const [type, setType] = useState<'lent' | 'borrowed'>('lent')
  const [amount, setAmount] = useState('')
  const [description, setDescription] = useState('')
  const [transactionDate, setTransactionDate] = useState(() => toIndiaDateInputValue())
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  
  const [searchQuery, setSearchQuery] = useState('')
  const [isSearching, setIsSearching] = useState(false)
  const [isFocused, setIsFocused] = useState(false)
  const personInput = useRef<HTMLInputElement>(null)
  const [searchResults, setSearchResults] = useState<SearchEntity[]>([])
  const [myContacts, setMyContacts] = useState<SearchEntity[]>([])
  const [selectedEntity, setSelectedEntity] = useState<SearchEntity | null>(null)
  const [newShadowName, setNewShadowName] = useState('')
  
  const [accounts, setAccounts] = useState<Account[]>([])
  const [selectedAccount, setSelectedAccount] = useState('')
  const [splitAccounts, setSplitAccounts] = useState(false)
  const [fundingRows, setFundingRows] = useState<FundingRow[]>([])
  const [fundingCreateKey, setFundingCreateKey] = useState<string | null>(null)
  const [isAddingAccount, setIsAddingAccount] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const requestId = useRef<string | null>(null)
  const requestFingerprint = useRef<string | null>(null)

  useEffect(() => {
    if (isOpen) {
      setTransactionDate(toIndiaDateInputValue())
      fetchInitialData()
    }
  }, [isOpen])

  const fetchInitialData = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const user = session?.user
      if (!user) return
      setCurrentUserId(user.id)

      const [contactResult, accountResult, balanceResult] = await Promise.all([
        supabase.from('contacts').select('id, name').eq('owner_id', user.id).order('name').limit(10),
        // RLS returns accounts owned by this user and accounts shared with them.
        supabase.from('accounts').select('id, name, opening_date').order('name'),
        supabase.from('account_balances').select('id, balance'),
      ])

      const { data: contacts } = contactResult
      if (contacts) setMyContacts(contacts.map(c => ({ id: c.id, name: c.name, subtitle: 'Shadow Contact', type: 'contact' })))

      const accData = accountResult.data
      const balData = balanceResult.data
      if (accData) {
        const balancesById = new Map((balData || []).map(balance => [balance.id, Number(balance.balance)]))
        const merged = accData.map(acc => {
          return { ...acc, balance: balancesById.get(acc.id) ?? 0 }
        })
        setAccounts(merged)
      }
    } catch {
      console.error('Could not load debt form choices')
    }
  }

  useEffect(() => {
    if (!searchQuery.trim()) {
      setSearchResults([])
      return
    }
    if (selectedEntity || newShadowName === searchQuery) return

    const delayDebounceFn = setTimeout(async () => {
      setIsSearching(true)
      try {
        const profileQuery = supabase.rpc('search_users', { search_term: searchQuery })
        const contactQuery = supabase.from('contacts').select('id, name').eq('owner_id', currentUserId).ilike('name', `%${searchQuery}%`).limit(3)

        const [profileRes, contactRes] = await Promise.all([profileQuery, contactQuery])
        const combined: SearchEntity[] = []
        
        if (contactRes.data) contactRes.data.forEach(c => combined.push({ id: c.id, name: c.name, subtitle: 'Shadow Contact', type: 'contact' }))
        if (profileRes.data) {
          profileRes.data.forEach((p: any) => {
            if (p.id !== currentUserId) {
              const displayName = p.full_name || p.username || 'Registered user'
              const usernameLabel = p.username ? '@' + p.username : 'Registered user'
              combined.push({ id: p.id, name: displayName, subtitle: 'Registered user ' + usernameLabel, type: 'profile' })
            }
          })
        }
        setSearchResults(combined)
      } catch {
        console.error('Debt counterparty search failed')
      } finally {
        setIsSearching(false)
      }
    }, 500)

    return () => clearTimeout(delayDebounceFn)
  }, [searchQuery, selectedEntity, newShadowName, currentUserId])

  const handleClose = (discard = false) => {
    if (!discard && (amount || description || searchQuery || newShadowName || transactionDate !== toIndiaDateInputValue()) &&
        !window.confirm('You have unsaved debt details. Discard them and close?')) return
    setType('lent')
    setAmount('')
    setDescription('')
    setTransactionDate(toIndiaDateInputValue())
    setSearchQuery('')
    setSearchResults([])
    setSelectedEntity(null)
    setNewShadowName('')
    setSelectedAccount('')
    setSplitAccounts(false)
    setFundingRows([])
    setFundingCreateKey(null)
    requestId.current = null
    requestFingerprint.current = null
    onClose()
  }

  useEffect(() => {
    if (!isOpen) return
    const closeOnBack = (event: Event) => {
      if (amount || description || searchQuery || newShadowName || transactionDate !== toIndiaDateInputValue()) {
        if (!window.confirm('You have unsaved debt details. Discard them and close?')) {
          event.preventDefault()
          return
        }
      }
      handleClose(true)
    }
    window.addEventListener('rr:modal-back', closeOnBack)
    return () => window.removeEventListener('rr:modal-back', closeOnBack)
  }, [isOpen, amount, description, searchQuery, newShadowName, transactionDate])

  const totalCents = Math.round((parseFloat(amount) || 0) * 100)
  const fundingCents = fundingRows.reduce((sum, row) => sum + Math.round((Number(row.amount) || 0) * 100), 0)
  const remainingCents = totalCents - fundingCents

  const loadAccounts = async (): Promise<Account[]> => {
    const [accountResult, balanceResult] = await Promise.all([
      supabase.from('accounts').select('id, name, opening_date').order('name'),
      supabase.from('account_balances').select('id, balance'),
    ])
    const balancesById = new Map((balanceResult.data || []).map(balance => [balance.id, Number(balance.balance)]))
    return (accountResult.data || []).map(acc => ({ ...acc, balance: balancesById.get(acc.id) ?? 0 }))
  }

  const setSplitAccountsOn = (next: boolean) => {
    setSplitAccounts(next)
    if (next) {
      setFundingRows(current => current.length ? current : [
        { key: crypto.randomUUID(), accountId: selectedAccount, amount: '' },
        { key: crypto.randomUUID(), accountId: '', amount: '' },
      ])
    }
  }

  const updateFundingRow = (key: string, patch: Partial<FundingRow>) => {
    setFundingRows(current => current.map(row => row.key === key ? { ...row, ...patch } : row))
  }

  const buildFundingPlan = (): { account_id: string; amount: number }[] => {
    if (fundingRows.length < 2) throw new Error('Add at least two accounts to split the debt.')
    const ids = fundingRows.map(row => row.accountId)
    if (ids.some(id => !id) || new Set(ids).size !== ids.length) throw new Error('Choose a different account on each line.')
    const plan = fundingRows.map(row => {
      const cents = Math.round((Number(row.amount) || 0) * 100)
      const account = accounts.find(item => item.id === row.accountId)
      if (!account || cents <= 0) throw new Error('Enter an amount for each paying account.')
      if (isDateBeforeOpeningDate(transactionDate, account.opening_date)) {
        throw new Error(account.name + ' started on ' + account.opening_date + '; choose that date or later.')
      }
      return { account_id: account.id, amount: cents / 100 }
    })
    if (remainingCents !== 0) {
      throw new Error(remainingCents > 0
        ? 'Allocate the remaining amount to an account.'
        : 'The accounts add up to more than the debt amount.')
    }
    return plan
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsSubmitting(true)

    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) throw new Error('Not authenticated')

      const parsedAmount = parseFloat(amount)
      const fundingPlan = splitAccounts ? buildFundingPlan() : null
      if (!splitAccounts) {
        const account = accounts.find(item => item.id === selectedAccount)
        if (!account) throw new Error('Choose an account before saving this debt.')
        if (isDateBeforeOpeningDate(transactionDate, account.opening_date)) {
          throw new Error(account.name + ' started on ' + account.opening_date + '; choose that date or later.')
        }
      }
      let finalProfileId = null
      let finalShadowContactId = null

      if (selectedEntity) {
        if (selectedEntity.type === 'profile') finalProfileId = selectedEntity.id
        if (selectedEntity.type === 'contact') finalShadowContactId = selectedEntity.id
      }

      const requestPayload = {
        p_owner_id: user.id,
        p_counterparty_profile_id: finalProfileId,
        p_shadow_contact_id: finalShadowContactId,
        p_account_id: selectedAccount,
        p_amount: parsedAmount,
        p_description: description,
        p_is_emi: false,
        p_type: type,
        p_transaction_date: indiaDateInputToIso(transactionDate),
        p_new_shadow_contact_name: newShadowName.trim() || null
      }
      const fingerprint = JSON.stringify({ ...requestPayload, funding: fundingPlan })
      if (!requestId.current || requestFingerprint.current !== fingerprint) {
        requestId.current = crypto.randomUUID()
        requestFingerprint.current = fingerprint
      }
      const { error: rpcError } = fundingPlan
        ? await supabase.rpc('process_p2p_transaction_funded', {
            p_request_id: requestId.current,
            p_counterparty_profile_id: finalProfileId,
            p_shadow_contact_id: finalShadowContactId,
            p_new_shadow_contact_name: requestPayload.p_new_shadow_contact_name,
            p_type: type,
            p_description: description,
            p_transaction_date: requestPayload.p_transaction_date,
            p_total_amount: parsedAmount,
            p_funding: fundingPlan,
          } as never)
        : await supabase.rpc('process_p2p_transaction', {
            p_request_id: requestId.current,
            ...requestPayload
          })
      
      if (rpcError) throw rpcError

      window.dispatchEvent(new Event('rr:financial-data-changed'))
      handleClose(true)
      if (window.location.pathname === '/debts') window.location.reload()
    } catch (error: any) {
      console.error('Debt or IOU submission failed')
      alert(safeCaughtErrorMessage(error, 'Could not save this debt or IOU. Check the details and try again.'))
    } finally {
      setIsSubmitting(false)
    }
  }

  if (!isOpen) return null

  return (
    <FinancialModal title="Track P2P Debt" eyebrow="People & payments" onClose={() => handleClose()} closeLabel="Close debt form" busy={isSubmitting} className="financial-modal--debt" motionKey={type}>
        <form onSubmit={handleSubmit} className="fm-form"><div className="fm-body">
          
          <LiquidGlassSwitcher activeKey={type} label="Debt direction" className="app-modal-liquid-switcher app-debt-direction-switcher w-full">
            {(['lent', 'borrowed'] as const).map((t) => (
              <button
                key={t} type="button" onClick={() => setType(t)}
                {...liquidGlassItemProps(t, type === t, 'min-w-0 flex-1 justify-center px-2 py-2 text-center text-xs font-bold capitalize sm:text-sm')}
              >
                I {t}
              </button>
            ))}
          </LiquidGlassSwitcher>

          <div className="fm-money-date">
            <div className="fm-money">
              <label htmlFor="debt-amount">Amount</label>
              <div className="flex min-w-0 items-center justify-center text-4xl font-black">
                <IndianRupee className="w-8 h-8 shrink-0 text-white/50 mr-1" />
                <input id="debt-amount" type="number" step="0.01" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} className="min-w-0 bg-transparent border-none outline-none text-center w-full max-w-[200px] placeholder:text-white/20 appearance-none text-emerald-400" required disabled={isSubmitting} />
              </div>
            </div>
            <div className="fm-date">
              <label htmlFor="debt-occurrence-date" className="text-xs font-semibold tracking-wide text-white/50 uppercase">Occurred on</label>
              <DateInput id="debt-occurrence-date" aria-describedby="debt-occurrence-help" type="date" required value={transactionDate} max={toIndiaDateInputValue()} onChange={event => setTransactionDate(event.target.value)} disabled={isSubmitting} className="w-full color-scheme-dark bg-black/20 border border-white/10 rounded-xl px-4 py-3 text-white outline-none focus:border-indigo-500/50" />
              <span id="debt-occurrence-help" className="sr-only">The day the money was lent or borrowed.</span>
            </div>
          </div>

          <div className="fm-grid">
          <div className="fm-field fm-wide relative" data-fm-motion="debt-person">
            <label htmlFor="debt-person" className="text-xs font-semibold tracking-wide text-white/50 uppercase">
              <ModalChangeText text={type === 'lent' ? 'Who borrowed it?' : 'Who lent it to you?'}/>
            </label>
            <div className="relative fm-person-select">
              <input ref={personInput} id="debt-person" aria-label="Person" aria-expanded={isFocused && !selectedEntity && !newShadowName} aria-controls={isFocused ? 'debt-person-options' : undefined} aria-autocomplete="list" type="text" placeholder="Search people or contacts..." value={selectedEntity ? selectedEntity.name : (newShadowName || searchQuery)} onChange={(e) => { setSelectedEntity(null); setNewShadowName(''); setSearchQuery(e.target.value); setIsFocused(true) }} onFocus={() => setIsFocused(true)} onBlur={event => {if (!event.currentTarget.closest('.fm-field')?.contains(event.relatedTarget as Node | null)) setIsFocused(false)}} onKeyDown={event => {if(event.key === 'Enter' && isFocused && !selectedEntity && !newShadowName){event.preventDefault();const choice=(searchQuery ? searchResults : myContacts)[0];if(choice){setSelectedEntity(choice);setSearchQuery('');setIsFocused(false)}}}} className="min-w-0 w-full bg-black/20 border border-white/10 rounded-xl px-4 py-3 text-white outline-none focus:border-indigo-500/50 transition-colors" required disabled={isSubmitting} />
              {(selectedEntity || newShadowName) ? <button type="button" aria-label="Clear person" onClick={() => { setSelectedEntity(null); setNewShadowName(''); setSearchQuery(''); personInput.current?.focus();setIsFocused(true) }} className="fm-person-select-end"><X size={16}/></button> : <span className="fm-person-select-end" aria-hidden="true">{isSearching ? <Loader2 size={16} className="animate-spin"/> : <ChevronDown size={16}/>}</span>}
            </div>
            {isFocused && !selectedEntity && !newShadowName && <DropdownPanel anchor={personInput} onClose={() => setIsFocused(false)} id="debt-person-options" role="listbox" aria-label="People or contacts" onMouseDown={event => event.preventDefault()}>
              {!searchQuery && <span className="rr-dropdown-group">Your contacts</span>}
              {(searchQuery ? searchResults : myContacts).map(entity => <button key={`${entity.type}:${entity.id}`} type="button" role="option" aria-selected={false} className="rr-dropdown-option" onClick={() => { setSelectedEntity(entity);setSearchQuery('');setIsFocused(false) }}>{entity.name}<span className="fm-person-option-kind">{entity.type === 'contact' ? 'Contact' : 'Registered user'}</span></button>)}
              {isSearching && <span className="rr-dropdown-group" role="status">Searching...</span>}
              {searchQuery && !isSearching && !searchResults.some(r => r.name.toLowerCase() === searchQuery.toLowerCase()) && <button type="button" role="option" aria-selected={false} className="rr-dropdown-option" onClick={() => {setNewShadowName(searchQuery);setSearchQuery('');setSearchResults([]);setIsFocused(false)}}>Create contact: {searchQuery}<span className="fm-person-option-kind">Local tracking only</span></button>}
              {!searchQuery && !myContacts.length && <span className="rr-dropdown-group">Type a name to find or add a person</span>}
            </DropdownPanel>}

          </div>

          <div className="flex flex-col space-y-1">
            <label htmlFor="debt-description">For What?</label>
            <input id="debt-description" type="text" placeholder="e.g., iPhone 15, Dinner" value={description} onChange={(e) => setDescription(e.target.value)} className="w-full bg-black/20 border border-white/10 rounded-xl px-4 py-3 text-white placeholder:text-white/20 outline-none focus:border-emerald-500/50 focus:bg-black/40 transition-colors" required disabled={isSubmitting} />
          </div>

          <div className="min-w-0 flex flex-col space-y-1" data-fm-motion="debt-account">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="debt-account" className="text-xs font-semibold tracking-wide text-emerald-400 uppercase">
                  <ModalChangeText text={type === 'lent' ? 'Paid from' : 'Deposited to'}/>
                </label>
                <span className="-my-1 flex shrink-0 items-center gap-2 text-xs text-[var(--muted)]">
                  <span aria-hidden="true">Split</span>
                  <LiquidSwitch size="sm" label="Split across accounts" checked={splitAccounts} disabled={isSubmitting} onCheckedChange={setSplitAccountsOn} />
                </span>
              </div>
                {!splitAccounts && <AppSelect id="debt-account" aria-label="Debt account" required value={selectedAccount} onChange={(e) => { if (e.target.value === 'NEW') { setFundingCreateKey(null); setIsAddingAccount(true); return } setSelectedAccount(e.target.value) }} className="min-w-0 w-full bg-black/20 border border-white/10 rounded-xl px-4 py-3 text-white outline-none focus:border-indigo-500/50 transition-colors appearance-none" disabled={isSubmitting}>
                  <option value="">Choose an account</option>
                  <optgroup label="Accounts">{accounts.map(acc => (
                    <option key={acc.id} value={acc.id} className="text-slate-900">{acc.name} ({formatINR(acc.balance)})</option>
                  ))}</optgroup>
                  <option value="NEW" className="font-bold text-indigo-400">+ Create New Account</option>
                </AppSelect>}
                {splitAccounts && <div className="fm-funding space-y-2 rounded-xl border border-white/5 bg-black/10 p-3">
                  <div className="flex items-center justify-between text-xs"><span className="font-semibold text-slate-300">Paying accounts</span><span className={remainingCents === 0 ? 'text-emerald-300' : 'text-amber-300'}>{remainingCents === 0 ? 'Fully allocated' : remainingCents > 0 ? `₹${(remainingCents / 100).toFixed(2)} left to allocate` : `₹${(-remainingCents / 100).toFixed(2)} over the amount`}</span></div>
                  {fundingRows.map(row => <div key={row.key} className="grid grid-cols-[minmax(0,1fr)_96px_28px] items-center gap-1">
                    <AppSelect aria-label="Paying account" value={row.accountId} onChange={event => { if (event.target.value === 'NEW') { setFundingCreateKey(row.key); setIsAddingAccount(true); return } updateFundingRow(row.key, { accountId: event.target.value }) }} disabled={isSubmitting} className="min-w-0 w-full rounded-lg border border-white/10 bg-black/30 px-2 py-2 text-sm text-white outline-none">
                      <option value="" disabled>Choose account</option>
                      {accounts.map(acc => <option key={acc.id} value={acc.id} className="text-slate-900">{acc.name} ({formatINR(acc.balance)})</option>)}
                      <option value="NEW" className="font-bold text-indigo-400">+ Create New Account</option>
                    </AppSelect>
                    <input aria-label="Amount from this account" type="number" min="0.01" step="0.01" value={row.amount} onChange={event => updateFundingRow(row.key, { amount: event.target.value })} placeholder="₹ amount" disabled={isSubmitting} className="min-w-0 rounded-lg border border-white/10 bg-black/30 px-2 py-2 text-xs text-white" />
                    <button type="button" aria-label="Remove paying account" disabled={fundingRows.length <= 2 || isSubmitting} onClick={() => setFundingRows(current => current.filter(item => item.key !== row.key))} className="rounded-full p-1 text-slate-400 hover:bg-white/10 hover:text-white disabled:opacity-30"><X className="h-3.5 w-3.5" /></button>
                  </div>)}
                  <button type="button" disabled={fundingRows.length >= 10 || isSubmitting} onClick={() => setFundingRows(current => [...current, { key: crypto.randomUUID(), accountId: '', amount: '' }])} className="inline-flex items-center gap-1 text-xs text-emerald-300 disabled:opacity-40"><Plus className="h-3.5 w-3.5" />Add another account</button>
                </div>}
          </div>

          </div></div><footer className="fm-footer">
          <button type="submit" disabled={isSubmitting} className="w-full flex items-center justify-center py-3 rounded-xl bg-indigo-500 text-white font-bold text-base hover:bg-indigo-600 transition-all shadow-[0_0_15px_rgba(99,102,241,0.3)] disabled:opacity-50 sm:py-4 sm:text-lg">
            {isSubmitting ? <Loader2 className="w-6 h-6 animate-spin" /> : 'Log Handshake Transfer'}
          </button></footer>
        </form>
    {isAddingAccount && <AddAccountModal isOpen zIndex={215} onClose={() => { setIsAddingAccount(false); setFundingCreateKey(null) }} onSuccess={() => {
      const key = fundingCreateKey
      setIsAddingAccount(false)
      setFundingCreateKey(null)
      void loadAccounts().then(fresh => {
        const known = new Set(accounts.map(account => account.id))
        const created = fresh.find(account => !known.has(account.id))
        setAccounts(fresh)
        if (!created) return
        if (key) updateFundingRow(key, { accountId: created.id })
        else setSelectedAccount(created.id)
      })
    }} />}
    </FinancialModal>
  )
}
