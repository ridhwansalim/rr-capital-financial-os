import React, { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { X, Wallet, CreditCard, IndianRupee, Loader2, ChevronDown, Search, UserRound, Users } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useModalBack } from '../lib/useModalBack'
import { openingBalanceForAccountType, toIndiaDateInputValue } from '../lib/financeDate'
import { safeCaughtErrorMessage } from '../lib/safeErrorMessages'
import LiquidGlassSwitcher from './ui/LiquidGlassSwitcher'
import { liquidGlassItemProps } from './ui/liquidGlassSwitcherItem'

interface AddAccountModalProps {
  isOpen: boolean
  onClose: () => void
  onSuccess: () => void
}
type ProfileResult = { id: string; username: string | null; full_name: string | null }
type CreditGroup = { id: string; name: string; credit_limit: number }
type CreditCardOption = { id: string; name: string; credit_limit_group_id: string | null }

export default function AddAccountModal({ isOpen, onClose, onSuccess }: AddAccountModalProps) {
  const [name, setName] = useState('')
  // FIXED: The database expects exactly 'credit_card', not 'credit'
  const [type, setType] = useState<'bank' | 'cash' | 'credit_card' | 'pay_later'>('bank')
  const [accountGroup, setAccountGroup] = useState<'liquid' | 'credit'>('liquid')
  const [creditLimit, setCreditLimit] = useState('')
  const [openingBalance, setOpeningBalance] = useState('0')
  const [openingDate, setOpeningDate] = useState(() => toIndiaDateInputValue())
  const [institution, setInstitution] = useState('')
  const [cardNetwork, setCardNetwork] = useState('')
  const [lastFour, setLastFour] = useState('')
  const [notes, setNotes] = useState('')
  const [statementDay, setStatementDay] = useState('')
  const [dueDay, setDueDay] = useState('')
  const [isJoint, setIsJoint] = useState(false)
  const [memberSearch, setMemberSearch] = useState('')
  const [memberResults, setMemberResults] = useState<ProfileResult[]>([])
  const [selectedMember, setSelectedMember] = useState<ProfileResult | null>(null)
  const [creditGroups, setCreditGroups] = useState<CreditGroup[]>([])
  const [creditCards, setCreditCards] = useState<CreditCardOption[]>([])
  const [creditGroupId, setCreditGroupId] = useState('')
  const [shareWithCardId, setShareWithCardId] = useState('')
  const [createCreditGroup, setCreateCreditGroup] = useState(false)
  const [creditGroupName, setCreditGroupName] = useState('')
  const [currentOwnerId, setCurrentOwnerId] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const isDirty = Boolean(name || creditLimit || openingBalance !== '0' || openingDate !== toIndiaDateInputValue())

  const resetForm = () => {
    setName('')
    setType('bank')
    setAccountGroup('liquid')
    setCreditLimit('')
    setOpeningBalance('0')
    setOpeningDate(toIndiaDateInputValue())
    setInstitution(''); setCardNetwork(''); setLastFour(''); setNotes(''); setStatementDay(''); setDueDay(''); setIsJoint(false); setMemberSearch(''); setMemberResults([]); setSelectedMember(null)
    setCreditGroupId(''); setShareWithCardId(''); setCreateCreditGroup(false); setCreditGroupName('')
  }

  useEffect(() => {
    if (!isOpen) return
    void Promise.all([
      supabase.from('shared_credit_limit_groups').select('id,name,credit_limit').order('name'),
      supabase.from('accounts').select('id,name,credit_limit_group_id').in('type',['credit','credit_card','pay_later']).order('name'),
    ]).then(([groups,cards]) => { setCreditGroups((groups.data || []) as CreditGroup[]); setCreditCards((cards.data || []) as CreditCardOption[]) })
    void supabase.auth.getUser().then(({ data }) => setCurrentOwnerId(data.user?.id || ''))
  }, [isOpen])

  useEffect(() => {
    const term = memberSearch.trim()
    if (!isJoint || selectedMember || term.length < 2) { setMemberResults([]); return }
    const timer = window.setTimeout(async () => {
      const { data, error } = await supabase.rpc('search_users', { search_term: term })
      if (!error) setMemberResults(((data || []) as ProfileResult[]).filter(row => row.id !== currentOwnerId).slice(0, 5))
    }, 300)
    return () => window.clearTimeout(timer)
  }, [memberSearch, isJoint, selectedMember])


  useModalBack(isOpen, () => { resetForm(); onClose() }, isDirty, 'Discard this account and close the dialog?')

  const handleClose = (discard = false) => {
    if (!discard && isDirty && !window.confirm('Discard this account and close the dialog?')) return
    resetForm()
    onClose()
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsSubmitting(true)

    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) throw new Error('Not authenticated')
      if (isJoint && !selectedMember) throw new Error('Choose a registered co-owner for this joint account.')

      let selectedGroupId = creditGroupId || null
      const isCreditAccount = type === 'credit_card' || type === 'pay_later'
      if (isCreditAccount && (createCreditGroup || shareWithCardId)) {
        const { data: group, error: groupError } = await supabase.from('shared_credit_limit_groups').insert({ owner_id: user.id, name: creditGroupName.trim() || name.trim() || 'Shared credit pool', credit_limit: parseFloat(creditLimit || '0') }).select('id').single()
        if (groupError) throw groupError
        selectedGroupId = group.id
      }

      const payload: any = {
        name,
        type,
        owner_id: user.id,
        // Match the check for the new exact string
        credit_limit: isCreditAccount ? Number(creditGroups.find(group => group.id === selectedGroupId)?.credit_limit || creditLimit || 0) : 0,
        credit_limit_group_id: selectedGroupId,
        last_four: lastFour.trim() || null,
        opening_balance: openingBalanceForAccountType(openingBalance, type),
        opening_date: openingDate,
        institution: institution.trim() || null,
        card_network: type === 'credit_card' ? cardNetwork || null : null,
        notes: notes.trim() || null,
        statement_day: statementDay ? Number(statementDay) : null,
        due_day: dueDay ? Number(dueDay) : null,
      }

      const { data: createdAccount, error } = await supabase.from('accounts').insert(payload).select('id').single()
      if (error) throw error
      if (shareWithCardId && selectedGroupId) {
        const { error: linkError } = await supabase.from('accounts').update({ credit_limit_group_id: selectedGroupId, credit_limit: Number(creditLimit) }).eq('id', shareWithCardId)
        if (linkError) {
          await supabase.from('accounts').delete().eq('id', createdAccount.id)
          await supabase.from('shared_credit_limit_groups').delete().eq('id', selectedGroupId)
          throw linkError
        }
      }
      if (isJoint && selectedMember && createdAccount) {
        const { error: memberError } = await supabase.from('account_members').insert({ account_id: createdAccount.id, profile_id: selectedMember.id, invited_by: user.id, status: 'PENDING' })
        if (memberError) {
          await supabase.from('accounts').delete().eq('id', createdAccount.id)
          if (isCreditAccount && createCreditGroup && selectedGroupId) await supabase.from('shared_credit_limit_groups').delete().eq('id', selectedGroupId)
          throw memberError
        }
      }

      window.dispatchEvent(new Event('rr:financial-data-changed'))
      handleClose(true)
      onSuccess()
    } catch (error: any) {
      console.error('Account creation failed')
      alert(safeCaughtErrorMessage(error, 'Could not create this account. Check the details and try again.'))
    } finally {
      setIsSubmitting(false)
    }
  }

  if (!isOpen) return null

  return createPortal((
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-3 bg-black/60 backdrop-blur-md animate-in fade-in duration-200 sm:p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="add-account-title" className="app-account-entry-modal relative flex max-h-[calc(100dvh-1.5rem)] w-full max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden rounded-3xl border border-white/20 bg-white/10 p-3 text-white shadow-2xl backdrop-blur-2xl animate-in zoom-in-95 duration-200 sm:max-w-md sm:p-6">
        
        <div className="mb-2.5 flex shrink-0 items-start justify-between gap-3">
          <h2 id="add-account-title" className="min-w-0 pt-1 text-left text-xl font-bold">Add New Account</h2>
          <button
            type="button"
            aria-label="Close account form"
            onClick={() => handleClose()}
            className="-mr-1 -mt-1 shrink-0 rounded-full p-2 text-white/60 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand-primary)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col space-y-2 overflow-y-auto overscroll-contain pr-1 sm:space-y-6">
          
          {/* Choose the account family first, then its specific kind. */}
          <div className="space-y-2 sm:space-y-3">
            <LiquidGlassSwitcher activeKey={accountGroup} label="Account family" className="app-modal-liquid-switcher w-full">
              {([
                { id: 'liquid', title: 'Liquid', detail: 'Money you hold', icon: Wallet },
                { id: 'credit', title: 'Credit Line', detail: 'Borrowed spending limit', icon: CreditCard },
              ] as const).map(({ id, title, detail, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setAccountGroup(id)
                    setType(id === 'liquid' ? 'bank' : 'credit_card')
                  }}
                  aria-pressed={accountGroup === id}
                  {...liquidGlassItemProps(id, accountGroup === id, 'min-w-0 flex-1 gap-1.5 px-2 py-2 text-left text-xs sm:gap-3 sm:px-3 sm:py-3 sm:text-sm')}
                >
                  <Icon className={`h-5 w-5 shrink-0 ${accountGroup === id ? 'text-indigo-300' : ''}`} />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold">{title}</span>
                    <span className="app-account-tab-detail block text-[11px] text-[var(--muted)]">{detail}</span>
                  </span>
                </button>
              ))}
            </LiquidGlassSwitcher>
            <label className="relative block">
              <span className="sr-only">Account type</span>
              <select
                value={type}
                onChange={event => setType(event.target.value as typeof type)}
                className="w-full appearance-none rounded-xl border border-white/10 bg-black/25 px-4 py-2.5 pr-10 text-sm text-white outline-none focus:border-indigo-400/60 sm:py-3"
              >
                {accountGroup === 'liquid' ? <>
                  <option value="bank" className="text-slate-900">Bank account</option>
                  <option value="cash" className="text-slate-900">Cash in Hand / Wallet</option>
                  <option value="wallet" className="text-slate-900">Digital wallet</option>
                </> : <>
                  <option value="credit_card" className="text-slate-900">Credit card</option>
                  <option value="pay_later" className="text-slate-900">Pay Later</option>
                </>}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/50" />
            </label>
          </div>

          <div className="flex flex-col space-y-1">
            <label className="text-xs font-semibold tracking-wide text-white/50 uppercase">Account Name</label>
            <input 
              type="text"
              placeholder={type === 'credit_card' ? 'e.g., HDFC Millennia' : type === 'pay_later' ? 'e.g., Amazon Pay Later' : type === 'cash' ? 'e.g., Wallet Cash' : 'e.g., SBI Savings'}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full bg-black/20 border border-white/10 rounded-xl px-3 py-2 text-sm text-white placeholder:text-white/20 outline-none focus:border-indigo-500/50 transition-colors sm:px-4 sm:py-3"
              required
              disabled={isSubmitting}
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="min-w-0 space-y-1"><span className="text-[10px] font-semibold uppercase tracking-wide text-white/55 sm:text-xs">Institution</span><input value={institution} onChange={event => setInstitution(event.target.value)} placeholder="Bank / issuer" className="w-full rounded-xl border border-white/10 bg-black/20 px-3 py-2.5 text-sm text-white outline-none focus:border-indigo-500/50" disabled={isSubmitting} /></label>
            {type === 'credit_card' ? <label className="min-w-0 space-y-1"><span className="text-[10px] font-semibold uppercase tracking-wide text-white/55 sm:text-xs">Card network</span><select value={cardNetwork} onChange={event => setCardNetwork(event.target.value)} className="w-full rounded-xl border border-white/10 bg-black/20 px-3 py-2.5 text-sm text-white outline-none"><option value="" className="text-slate-900">Select</option>{['Visa','Mastercard','RuPay','American Express','Other'].map(item => <option key={item} value={item} className="text-slate-900">{item}</option>)}</select></label> : <div />}
          </div>
          <label className="block space-y-1"><span className="text-[10px] font-semibold uppercase tracking-wide text-white/55 sm:text-xs">Last 4 digits (optional)</span><input value={lastFour} onChange={event => setLastFour(event.target.value.replace(/\D/g,'').slice(0,4))} inputMode="numeric" maxLength={4} placeholder="1234" className="w-full rounded-xl border border-white/10 bg-black/20 px-3 py-2.5 text-sm text-white" /></label>
          {(type === 'credit_card' || type === 'pay_later') && <div className="grid grid-cols-2 gap-2"><label className="space-y-1"><span className="text-[10px] font-semibold uppercase tracking-wide text-white/55">Statement day</span><input type="number" min="1" max="31" value={statementDay} onChange={event => setStatementDay(event.target.value)} placeholder="1–31" className="w-full rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-sm text-white" /></label><label className="space-y-1"><span className="text-[10px] font-semibold uppercase tracking-wide text-white/55">Payment due day</span><input type="number" min="1" max="31" value={dueDay} onChange={event => setDueDay(event.target.value)} placeholder="1–31" className="w-full rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-sm text-white" /></label></div>}

          <div className={type === 'credit_card' || type === 'pay_later' ? 'grid grid-cols-2 gap-2' : ''}>
            {(type === 'credit_card' || type === 'pay_later') && (
              <div className="flex min-w-0 flex-col space-y-1">
                <label className="text-[10px] font-semibold tracking-wide text-white/50 uppercase sm:text-xs">Credit Limit</label>
                <div className="relative">
                  <IndianRupee className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-white/40" />
                  <input type="number" placeholder="100000" value={creditLimit} onChange={event => setCreditLimit(event.target.value)} className="w-full bg-black/20 border border-white/10 rounded-xl pl-7 pr-2 py-2.5 text-white placeholder:text-white/20 outline-none focus:border-indigo-500/50 transition-colors appearance-none sm:py-3" required disabled={isSubmitting} />
                </div>
              </div>
            )}

            <div className="flex min-w-0 flex-col space-y-1">
              <label htmlFor="account-opening-balance" className="text-[10px] font-semibold tracking-wide text-white/50 uppercase sm:text-xs">{type === 'credit_card' || type === 'pay_later' ? 'Outstanding' : 'Starting balance'}</label>
              <div className="relative">
                <IndianRupee className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-white/40" />
                <input id="account-opening-balance" type="number" min="0" max="9999999999.99" step="0.01" value={openingBalance} onChange={event => setOpeningBalance(event.target.value)} className="w-full bg-black/20 border border-white/10 rounded-xl pl-7 pr-2 py-2.5 text-white outline-none focus:border-indigo-500/50 transition-colors appearance-none sm:py-3" required disabled={isSubmitting} />
              </div>
            </div>
          </div>

          {(type === 'credit_card' || type === 'pay_later') && <div className="space-y-2 rounded-xl border border-white/10 bg-white/5 p-3">
            <p className="text-xs font-semibold">Share Credit Limit With Another Card</p>
            {!createCreditGroup && <select value={creditGroupId} onChange={event => { setCreditGroupId(event.target.value); setShareWithCardId('') }} className="w-full rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-sm text-white"><option value="" className="text-slate-900">Individual credit limit</option>{creditGroups.map(group => <option key={group.id} value={group.id} className="text-slate-900">{group.name} · ₹{Number(group.credit_limit).toLocaleString('en-IN')}</option>)}</select>}
            <select value={shareWithCardId} onChange={event => { setShareWithCardId(event.target.value); if (event.target.value) { setCreditGroupId(''); setCreateCreditGroup(true) } else setCreateCreditGroup(false) }} className="w-full rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-sm text-white"><option value="" className="text-slate-900">Select another card to create a shared pool</option>{creditCards.filter(card => !card.credit_limit_group_id).map(card => <option key={card.id} value={card.id} className="text-slate-900">{card.name}</option>)}</select>
            {createCreditGroup && <input value={creditGroupName} onChange={event => setCreditGroupName(event.target.value)} placeholder="Shared pool name, e.g. Family cards" className="w-full rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-sm text-white" />}
            <p className="text-[10px] text-white/60">Each linked card contributes its outstanding balance to the same master limit.</p>
          </div>}

          <div className="space-y-2 rounded-xl border border-white/10 bg-white/5 p-3">
            <label className="flex items-center gap-2 text-xs font-medium"><input type="checkbox" checked={isJoint} onChange={event => { setIsJoint(event.target.checked); setSelectedMember(null) }} /><Users className="h-4 w-4 text-[var(--brand-primary)]" />Joint account (co-owner accepts access invitation)</label>
            {isJoint && <div className="relative">
              {selectedMember ? <button type="button" onClick={() => { setSelectedMember(null); setMemberSearch('') }} className="flex w-full items-center justify-between rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-left text-sm"><span><UserRound className="mr-2 inline h-4 w-4" />{selectedMember.full_name || selectedMember.username}</span><X className="h-4 w-4" /></button> : <><Search className="absolute left-3 top-2.5 h-4 w-4 text-white/40" /><input value={memberSearch} onChange={event => setMemberSearch(event.target.value)} placeholder="Search registered co-owner" className="w-full rounded-lg border border-white/10 bg-black/20 py-2 pl-9 pr-3 text-sm text-white" />{memberResults.length > 0 && <div className="absolute inset-x-0 top-full z-30 mt-1 overflow-hidden rounded-lg border border-white/10 bg-slate-900 shadow-xl">{memberResults.map(profile => <button type="button" key={profile.id} onClick={() => { setSelectedMember(profile); setMemberResults([]); setMemberSearch('') }} className="block w-full px-3 py-2 text-left text-sm hover:bg-white/10">{profile.full_name || profile.username || 'RR Capital member'} <span className="text-white/50">{profile.username ? `@${profile.username}` : ''}</span></button>)}</div>}</>}
            </div>}
          </div>

          <label className="space-y-1"><span className="text-xs font-semibold uppercase tracking-wide text-white/50">Notes</span><textarea value={notes} onChange={event => setNotes(event.target.value)} rows={2} className="w-full resize-none rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-sm text-white outline-none" disabled={isSubmitting} /></label>

            <div className="flex flex-col space-y-1">
            <label htmlFor="account-opening-date" className="text-xs font-semibold tracking-wide text-white/50 uppercase">Start tracking from</label>
            <input id="account-opening-date" type="date" max={toIndiaDateInputValue()} value={openingDate} onChange={event => setOpeningDate(event.target.value)} className="w-full color-scheme-dark bg-black/20 border border-white/10 rounded-xl px-3 py-2 text-sm text-white outline-none focus:border-indigo-500/50 sm:px-4 sm:py-3" required disabled={isSubmitting} />
          </div>

          <button 
            type="submit"
            disabled={isSubmitting}
            className="w-full flex items-center justify-center py-3 mt-1 rounded-xl bg-white text-slate-900 font-bold text-base hover:bg-slate-200 transition-all shadow-[0_0_20px_rgba(255,255,255,0.1)] hover:shadow-[0_0_25px_rgba(255,255,255,0.2)] disabled:opacity-50 sm:py-4 sm:text-lg"
          >
            {isSubmitting ? <Loader2 className="w-6 h-6 animate-spin" /> : 'Create Account'}
          </button>

        </form>
      </div>
    </div>
  ), document.body)
}
