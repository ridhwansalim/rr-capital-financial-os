import AppSelect from './ui/AppSelect'
import ModalSelectionMotion, {ModalPresence} from './ui/ModalSelectionMotion'
import ModalChangeText from './ui/ModalChangeText'
import ModalDisclosure from './ui/ModalDisclosure'
import DateInput from './ui/DateInput'
import React, { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { X, Wallet, CreditCard, IndianRupee, Loader2, ChevronDown, Search, UserRound, Users } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useModalBack } from '../lib/useModalBack'
import { openingBalanceForAccountType, toIndiaDateInputValue } from '../lib/financeDate'
import { safeCaughtErrorMessage } from '../lib/safeErrorMessages'
import { formatSupabaseFailure, logSupabaseFailure } from '../lib/supabaseDiagnostics'
import LiquidGlassSwitcher from './ui/LiquidGlassSwitcher'
import { liquidGlassItemProps } from './ui/liquidGlassSwitcherItem'
import './account-entry.css'
import LoanTermsFields from './LoanTermsFields'
import { loanTermsDraft, loanTermsPayload } from '../lib/loanTerms'

interface AddAccountModalProps {
  isOpen: boolean
  onClose: () => void
  onSuccess: () => void
  zIndex?: number
}
type ProfileResult = { id: string; username: string | null; full_name: string | null }
type CreditGroup = { id: string; name: string; credit_limit: number; owner_id: string }
type CreditCardOption = { id: string; name: string; credit_limit_group_id: string | null; owner_id: string }

function readJwtClaims(token: string | undefined): { sub?: string; role?: string } | null {
  if (!token) return null
  try {
    const payload = token.split('.')[1]
    if (!payload) return null
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/')
    return JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='))) as { sub?: string; role?: string }
  } catch {
    return null
  }
}

export default function AddAccountModal({ isOpen, onClose, onSuccess, zIndex = 120 }: AddAccountModalProps) {
  const [name, setName] = useState('')
  const [loanTerms, setLoanTerms] = useState(loanTermsDraft)
  const [type, setType] = useState<'bank' | 'cash' | 'wallet' | 'credit_card' | 'pay_later' | 'loan'>('bank')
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
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [currentOwnerId, setCurrentOwnerId] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const isCreditAccount = type === 'credit_card' || type === 'pay_later'
  const isLiability = isCreditAccount || type === 'loan'
  const selectedCreditGroup = creditGroups.find(group => group.id === creditGroupId)
  const creditArrangement = creditGroupId ? `group:${creditGroupId}` : shareWithCardId ? `card:${shareWithCardId}` : ''
  const isDirty = Boolean(JSON.stringify(loanTerms)!==JSON.stringify(loanTermsDraft()) || name || creditLimit || openingBalance !== '0' || openingDate !== toIndiaDateInputValue() || institution || cardNetwork || lastFour || notes || statementDay || dueDay || isJoint || creditArrangement)

  const resetForm = () => {
    setName('')
    setLoanTerms(loanTermsDraft())
    setType('bank')
    setAccountGroup('liquid')
    setCreditLimit('')
    setOpeningBalance('0')
    setOpeningDate(toIndiaDateInputValue())
    setInstitution(''); setCardNetwork(''); setLastFour(''); setNotes(''); setStatementDay(''); setDueDay(''); setIsJoint(false); setMemberSearch(''); setMemberResults([]); setSelectedMember(null)
    setCreditGroupId(''); setShareWithCardId(''); setDetailsOpen(false)
  }

  useEffect(() => {
    if (!isOpen) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = previousOverflow }
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return
    let active = true
    setCreditGroups([])
    setCreditCards([])
    void (async () => {
      const { data: { user }, error: authError } = await supabase.auth.getUser()
      if (!active) return
      if (authError || !user) {
        setCurrentOwnerId('')
        return
      }
      setCurrentOwnerId(user.id)
      const [groups, cards] = await Promise.all([
        supabase.from('shared_credit_limit_groups').select('id,name,credit_limit,owner_id').eq('owner_id', user.id).order('name'),
        supabase.from('accounts').select('id,name,credit_limit_group_id,owner_id').eq('owner_id', user.id).in('type',['credit','credit_card','pay_later']).order('name'),
      ])
      if (!active) return
      setCreditGroups((groups.data || []) as CreditGroup[])
      setCreditCards((cards.data || []) as CreditCardOption[])
    })()
    return () => { active = false }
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
      const { data: { session }, error: sessionError } = await supabase.auth.getSession()
      if (sessionError) throw sessionError
      let activeSession = session
      let claims = readJwtClaims(activeSession?.access_token)
      if (!claims || claims.role !== 'authenticated' || claims.sub !== user.id) {
        const { data: refreshed, error: refreshError } = await supabase.auth.refreshSession()
        if (refreshError) throw refreshError
        activeSession = refreshed.session
        claims = readJwtClaims(activeSession?.access_token)
      }
      if (!claims || claims.role !== 'authenticated' || claims.sub !== user.id) {
        throw new Error('Authentication error: refresh the sign-in session and retry')
      }
      const accountOwnerId = claims.sub
      if (isJoint && !selectedMember) throw new Error('Choose a registered co-owner for this joint account.')

      let selectedGroupId = isCreditAccount ? creditGroupId || null : null
      const linkedCardId = isCreditAccount ? shareWithCardId : ''
      if (selectedGroupId && !creditGroups.some(group => group.id === selectedGroupId && group.owner_id === user.id)) {
        throw new Error('This shared credit pool is not owned by your account. Choose one of your own pools or use an individual credit limit.')
      }
      if (linkedCardId && !creditCards.some(card => card.id === linkedCardId && card.owner_id === user.id && !card.credit_limit_group_id)) {
        throw new Error('This card is not owned by your account and cannot be linked to your shared credit pool.')
      }
      if (linkedCardId) {
        const { data: group, error: groupError } = await supabase.from('shared_credit_limit_groups').insert({ owner_id: accountOwnerId, name: name.trim() || 'Shared credit pool', credit_limit: parseFloat(creditLimit || '0') }).select('id').single()
        if (groupError) throw groupError
        selectedGroupId = group.id
      }

      const payload: any = {
        name,
        type,
        owner_id: accountOwnerId,
        secondary_owner_id: isJoint ? selectedMember?.id || null : null,
        // Match the check for the new exact string
        credit_limit: isCreditAccount ? Number(creditGroups.find(group => group.id === selectedGroupId)?.credit_limit ?? (creditLimit || 0)) : 0,
        credit_limit_group_id: selectedGroupId,
        last_four: lastFour.trim() || null,
        opening_balance: openingBalanceForAccountType(openingBalance, type),
        opening_date: openingDate,
        institution: institution.trim() || null,
        card_network: type === 'credit_card' ? cardNetwork || null : null,
        notes: notes.trim() || null,
        statement_day: statementDay ? Number(statementDay) : null,
        due_day: dueDay ? Number(dueDay) : null,
        ...(type === 'loan' ? loanTermsPayload(loanTerms) : {}),
      }

      // INSERT ... RETURNING also evaluates the account SELECT policy. That
      // policy resolves ownership through a lookup of the new row, so create
      // the id locally and avoid requiring SELECT visibility in this INSERT.
      const createdAccountId = crypto.randomUUID()
      const { error } = await supabase.from('accounts').insert({ ...payload, id: createdAccountId })
      if (error) throw error
      if (linkedCardId && selectedGroupId) {
        const { error: linkError } = await supabase.from('accounts').update({ credit_limit_group_id: selectedGroupId, credit_limit: Number(creditLimit) }).eq('id', linkedCardId)
        if (linkError) {
          await supabase.from('accounts').delete().eq('id', createdAccountId)
          await supabase.from('shared_credit_limit_groups').delete().eq('id', selectedGroupId)
          throw linkError
        }
      }
      window.dispatchEvent(new Event('rr:financial-data-changed'))
      handleClose(true)
      onSuccess()
    } catch (error: any) {
      if (error && typeof error === 'object' && ('code' in error || 'status' in error || 'details' in error)) {
        alert(formatSupabaseFailure(logSupabaseFailure('account-create', error)))
      } else alert(safeCaughtErrorMessage(error, 'Could not create this account. Check the details and try again.'))
    } finally {
      setIsSubmitting(false)
    }
  }

  if (!isOpen) return null

  return createPortal((
    <div className="account-create-overlay fixed inset-0" style={{ zIndex }}>
      <div role="dialog" aria-modal="true" aria-labelledby="add-account-title" className="app-account-entry-modal account-create-modal"><ModalSelectionMotion selectionKey={`${accountGroup}:${type}:${creditArrangement}:${isJoint}:${detailsOpen}`}>
        <header className="account-create-header">
          <div>
            <p className="account-create-eyebrow">Your money, connected</p>
            <h2 id="add-account-title">Add New Account</h2>
          </div>
          <button type="button" aria-label="Close account form" onClick={() => handleClose()} disabled={isSubmitting} className="account-create-close"><X size={20} /></button>
        </header>

        <form id="add-account-form" onSubmit={handleSubmit} className="account-create-body">
          <LiquidGlassSwitcher activeKey={accountGroup} label="Account family" className="app-modal-liquid-switcher account-create-family">
            {([
              { id: 'liquid', title: 'Liquid', icon: Wallet },
              { id: 'credit', title: 'Credit line', icon: CreditCard },
            ] as const).map(({ id, title, icon: Icon }) => (
              <button key={id} type="button" disabled={isSubmitting} onClick={() => {
                setAccountGroup(id)
                setType(id === 'liquid' ? 'bank' : 'credit_card')
              }} aria-pressed={accountGroup === id} {...liquidGlassItemProps(id, accountGroup === id, 'min-w-0 flex-1 justify-center gap-2 px-3 py-2.5')}>
                <Icon size={18} /><span>{title}</span>
              </button>
            ))}
          </LiquidGlassSwitcher>

          <div className="account-create-grid">
            <label data-fm-motion="account-field" className="account-create-field">
              <span>Account type</span>
              <span className="account-create-select">
                <AppSelect aria-label="Account type" value={type} onChange={event => {setType(event.target.value as typeof type);if(event.target.value==='loan')setOpeningBalance('')}} disabled={isSubmitting}>
                  {accountGroup === 'liquid' ? <>
                    <option value="bank">Bank account</option><option value="cash">Cash in Hand / Wallet</option><option value="wallet">Digital wallet</option>
                  </> : <><option value="credit_card">Credit card</option><option value="pay_later">Pay Later</option><option value="loan">Loan account</option></>}
                </AppSelect><ChevronDown size={16} />
              </span>
            </label>
            <label data-fm-motion="account-field" className="account-create-field">
              <span>Account name</span>
              <input type="text" placeholder={type === 'credit_card' ? 'e.g., HDFC Millennia' : type === 'loan' ? 'e.g., Bajaj Finance personal loan' : type === 'pay_later' ? 'e.g., Amazon Pay Later' : type === 'cash' ? 'e.g., Wallet Cash' : 'e.g., SBI Savings'} value={name} onChange={event => setName(event.target.value)} required disabled={isSubmitting} />
            </label>
            {type === 'loan' && <label data-fm-motion="account-field" className="account-create-field"><span>Original loan amount</span><span className="account-create-money"><IndianRupee size={15}/><input aria-label="Original loan amount" required type="number" min="0.01" max="9999999999.99" step="0.01" value={loanTerms.originalAmount} onChange={e=>setLoanTerms({...loanTerms,originalAmount:e.target.value})} disabled={isSubmitting}/></span></label>}
            <label data-fm-motion="account-field" className="account-create-field">
              <span><ModalChangeText text={isLiability ? 'Outstanding' : 'Starting balance'}/></span>
              <span className="account-create-money"><IndianRupee size={15} /><input id="account-opening-balance" aria-label={isLiability ? 'Outstanding' : 'Starting balance'} type="number" min="0" max="9999999999.99" step="0.01" value={openingBalance} onChange={event => setOpeningBalance(event.target.value)} required disabled={isSubmitting} /></span>
            </label>
            <label data-fm-motion="account-field" className="account-create-field">
              <span>Start tracking from</span>
              <DateInput id="account-opening-date" type="date" max={toIndiaDateInputValue()} value={openingDate} onChange={event => setOpeningDate(event.target.value)} required disabled={isSubmitting} />
            </label>
            {type === 'loan' && <label data-fm-motion="account-field" className="account-create-field"><span>Lender (optional)</span><input value={institution} onChange={event => setInstitution(event.target.value)} placeholder="Bank, finance company, or other lender" disabled={isSubmitting} /></label>}
            <ModalPresence show={isCreditAccount} className="account-motion-pair">
              <label data-fm-motion="account-field" className="account-create-field">
                <span><ModalChangeText text={selectedCreditGroup ? 'Shared limit' : 'Credit limit'}/></span>
                <span className="account-create-money"><IndianRupee size={15} /><input type="number" min="0" step="0.01" aria-label={selectedCreditGroup ? 'Shared limit' : 'Credit limit'} placeholder="100000" value={selectedCreditGroup ? selectedCreditGroup.credit_limit : creditLimit} onChange={event => setCreditLimit(event.target.value)} required={!selectedCreditGroup} readOnly={!!selectedCreditGroup} disabled={isSubmitting} /></span>
              </label>
              <label data-fm-motion="account-field" className="account-create-field">
                <span>Credit limit sharing</span>
                <span className="account-create-select">
                  <AppSelect value={creditArrangement} disabled={isSubmitting} title="Linked cards use one combined credit limit." onChange={event => {
                    const value = event.target.value
                    setCreditGroupId(value.startsWith('group:') ? value.slice(6) : '')
                    setShareWithCardId(value.startsWith('card:') ? value.slice(5) : '')
                  }}>
                    <option value="">Individual limit</option>
                    {creditGroups.length > 0 && <optgroup label="Existing shared limits">{creditGroups.map(group => <option key={group.id} value={`group:${group.id}`}>{group.name}</option>)}</optgroup>}
                    {creditCards.some(card => !card.credit_limit_group_id) && <optgroup label="Share with a card">{creditCards.filter(card => !card.credit_limit_group_id).map(card => <option key={card.id} value={`card:${card.id}`}>{card.name}</option>)}</optgroup>}
                  </AppSelect><ChevronDown size={16} />
                </span>
              </label>
            </ModalPresence>
          </div>

          {type === 'loan' && <><p className="account-edit-help">Original amount is what you borrowed. Outstanding is the principal still owed on your tracking start date. Enter both as positive amounts.</p><ModalDisclosure className="account-create-details" summary={<>Loan terms &amp; repayment plan <ChevronDown size={16}/></>}><LoanTermsFields value={loanTerms} onChange={setLoanTerms} dueDay={dueDay} onDueDay={setDueDay} statementDay={statementDay} onStatementDay={setStatementDay} disabled={isSubmitting}/></ModalDisclosure></>}
          <section className="account-create-joint">
            <label className="account-create-check"><input type="checkbox" checked={isJoint} disabled={isSubmitting} onChange={event => { setIsJoint(event.target.checked); setSelectedMember(null) }} /><Users size={17} /><span>Joint account</span></label>
            <ModalPresence show={isJoint}><div className="account-create-member">
              {selectedMember ? <button type="button" disabled={isSubmitting} onClick={() => { setSelectedMember(null); setMemberSearch('') }} className="account-create-member-selected"><UserRound size={17} /><span>{selectedMember.full_name || selectedMember.username}</span><X size={16} /></button> : <>
                <label className="account-create-member-search"><Search size={17} /><input aria-label="Search registered co-owner" value={memberSearch} onChange={event => setMemberSearch(event.target.value)} placeholder="Search registered co-owner" disabled={isSubmitting} /></label>
                {memberResults.length > 0 && <div className="rr-menu-surface account-create-member-results">{memberResults.map(profile => <button type="button" key={profile.id} onClick={() => { setSelectedMember(profile); setMemberResults([]); setMemberSearch('') }}><span>{profile.full_name || profile.username || 'RR Capital member'}</span><small>{profile.username ? `@${profile.username}` : ''}</small></button>)}</div>}
              </>}
              <p>The co-owner gets access after accepting your invitation.</p>
            </div></ModalPresence>
          </section>

          <ModalDisclosure className="account-create-details" open={detailsOpen} onOpenChange={setDetailsOpen} summary={<>Optional details <ChevronDown size={16}/></>}>
            <div className="account-create-grid account-create-extras">
              {type !== 'loan' && <label data-fm-motion="account-field" className="account-create-field"><span>Bank / issuer</span><input value={institution} onChange={event => setInstitution(event.target.value)} placeholder="For identifying this account" disabled={isSubmitting} /></label>}
              <label data-fm-motion="account-field" className="account-create-field"><span>Last 4 digits</span><input value={lastFour} onChange={event => setLastFour(event.target.value.replace(/\D/g, '').slice(0,4))} inputMode="numeric" maxLength={4} placeholder="Optional" disabled={isSubmitting} /></label>
              <ModalPresence show={type === 'credit_card'}><label data-fm-motion="account-field" className="account-create-field"><span>Card network</span><span className="account-create-select"><AppSelect value={cardNetwork} onChange={event => setCardNetwork(event.target.value)} disabled={isSubmitting}><option value="">Not specified</option>{['Visa','Mastercard','RuPay','American Express','Other'].map(item => <option key={item}>{item}</option>)}</AppSelect><ChevronDown size={16} /></span></label></ModalPresence>
              <ModalPresence show={isCreditAccount} className="account-create-billing-presence"><div className="account-create-billing"><label data-fm-motion="account-field" className="account-create-field"><span>Statement day</span><input type="number" min="1" max="31" value={statementDay} onChange={event => setStatementDay(event.target.value)} placeholder="1-31" disabled={isSubmitting} /></label><label data-fm-motion="account-field" className="account-create-field"><span>Payment due day</span><input type="number" min="1" max="31" value={dueDay} onChange={event => setDueDay(event.target.value)} placeholder="1-31" disabled={isSubmitting} /></label></div></ModalPresence>
              <label className="account-create-field account-create-notes"><span>Notes</span><textarea value={notes} onChange={event => setNotes(event.target.value)} rows={2} placeholder="Anything you want to remember" disabled={isSubmitting} /></label>
            </div>
          </ModalDisclosure>
        </form>
        <footer className="account-create-footer">
          <button type="submit" form="add-account-form" disabled={isSubmitting}>{isSubmitting ? <><Loader2 className="animate-spin" size={19} />Creating...</> : 'Create Account'}</button>
        </footer>
      </ModalSelectionMotion></div>
    </div>
  ), document.body)
}
