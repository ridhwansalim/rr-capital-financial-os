import AppSelect from './ui/AppSelect'
import ModalSelectionMotion, {ModalPresence} from './ui/ModalSelectionMotion'
import ModalChangeText from './ui/ModalChangeText'
import ModalDisclosure from './ui/ModalDisclosure'
import DateInput from './ui/DateInput'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { X, IndianRupee, Loader2, Trash2, AlertTriangle, ChevronDown, Search, Users } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useModalBack } from '../lib/useModalBack'
import { safeCaughtErrorMessage } from '../lib/safeErrorMessages'
import { formatSupabaseFailure, logSupabaseFailure } from '../lib/supabaseDiagnostics'
import { openingBalanceForAccountType, toIndiaDateInputValue } from '../lib/financeDate'
import { formatINR } from '../lib/formatCurrency'
import './account-entry.css'
import LoanTermsFields from './LoanTermsFields'
import { loanTermsDraft, loanTermsPayload, type LoanTerms } from '../lib/loanTerms'

type Member = { id: string; profile_id: string; status: string; invited_by: string }
type Profile = { id: string; full_name: string | null; username: string | null }
type CreditGroup = { id: string; name: string; credit_limit: number; owner_id: string }
type CreditCardOption = { id: string; name: string; credit_limit_group_id: string | null; owner_id: string }
interface Account extends LoanTerms {
  id: string; name: string; type: string; credit_limit: number; balance: number; institution?: string | null; card_network?: string | null
  opening_balance?: number; opening_date?: string; statement_day?: number | null; due_day?: number | null; notes?: string | null; credit_limit_group_id?: string | null; last_four?: string | null; secondary_owner_id?: string | null
}
interface EditAccountModalProps { isOpen: boolean; onClose: () => void; onSuccess: () => void; account: Account | null }
const isCreditType = (type: string) => ['credit_card','credit','pay_later'].includes(type)

export default function EditAccountModal({ isOpen, onClose, onSuccess, account }: EditAccountModalProps) {
  const [name, setName] = useState('')
  const [loanTerms, setLoanTerms] = useState(loanTermsDraft)
  const [type, setType] = useState('bank')
  const [institution, setInstitution] = useState('')
  const [cardNetwork, setCardNetwork] = useState('')
  const [lastFour, setLastFour] = useState('')
  const [creditLimit, setCreditLimit] = useState('')
  const [openingBalance, setOpeningBalance] = useState('')
  const [openingDate, setOpeningDate] = useState('')
  const [adjustment, setAdjustment] = useState('')
  const [openingCorrection, setOpeningCorrection] = useState('')
  const [statementDay, setStatementDay] = useState('')
  const [dueDay, setDueDay] = useState('')
  const [notes, setNotes] = useState('')
  const [creditGroups, setCreditGroups] = useState<CreditGroup[]>([])
  const [otherCreditCards, setOtherCreditCards] = useState<CreditCardOption[]>([])
  const [creditGroupId, setCreditGroupId] = useState('')
  const [linkCreditAccountId, setLinkCreditAccountId] = useState('')
  const [newGroupName, setNewGroupName] = useState('')
  const [members, setMembers] = useState<Member[]>([])
  const [memberLabels, setMemberLabels] = useState<Record<string,string>>({})
  const [memberSearch, setMemberSearch] = useState('')
  const [memberResults, setMemberResults] = useState<Profile[]>([])
  const [isJointAccount, setIsJointAccount] = useState(false)
  const [secondaryOwnerId, setSecondaryOwnerId] = useState('')
  const [secondaryOwnerLabel, setSecondaryOwnerLabel] = useState('')
  const [hasLedgerHistory, setHasLedgerHistory] = useState(false)
  const [ledgerCheckComplete, setLedgerCheckComplete] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false)
  const [historyDeleteName, setHistoryDeleteName] = useState('')
  // With ledger history the starting balance is locked; a typed value becomes a correction entry for the difference.
  const openingCorrectionDelta = useMemo(() => {
    if (!account || !hasLedgerHistory || !openingCorrection.trim()) return 0
    try { return Math.round((openingBalanceForAccountType(openingCorrection, type) - Number(account.opening_balance || 0)) * 100) / 100 }
    catch { return Number.NaN }
  }, [account, hasLedgerHistory, openingCorrection, type])
  const dirty = useMemo(() => Boolean(account && (JSON.stringify(loanTerms)!==JSON.stringify(loanTermsDraft(account)) || name !== account.name || type !== account.type || institution !== (account.institution || '') || cardNetwork !== (account.card_network || '') || lastFour !== (account.last_four || '') || creditLimit !== String(account.credit_limit || '') || statementDay !== String(account.statement_day || '') || dueDay !== String(account.due_day || '') || notes !== (account.notes || '') || creditGroupId !== (account.credit_limit_group_id || '') || isJointAccount !== Boolean(account.secondary_owner_id) || secondaryOwnerId !== (account.secondary_owner_id || '') || Boolean(linkCreditAccountId) || adjustment !== '' || openingCorrection !== '' || (!hasLedgerHistory && (openingBalance !== String((isCreditType(account.type) || account.type === 'loan') ? Math.abs(account.opening_balance || 0) : account.opening_balance || 0) || openingDate !== (account.opening_date || ''))))), [loanTerms,account,name,type,institution,cardNetwork,lastFour,creditLimit,statementDay,dueDay,notes,creditGroupId,isJointAccount,secondaryOwnerId,linkCreditAccountId,adjustment,openingCorrection,hasLedgerHistory,openingBalance,openingDate])
  useModalBack(isOpen, onClose, dirty, 'Discard your account changes and close the dialog?')

  useEffect(() => {
    if (!isOpen) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = previousOverflow }
  }, [isOpen])

  useEffect(() => {
    if (!account || !isOpen) return
    setName(account.name); setType(account.type); setInstitution(account.institution || ''); setCardNetwork(account.card_network || ''); setLastFour(account.last_four || '')
    setLoanTerms(loanTermsDraft(account))
    setCreditLimit(String(account.credit_limit || '')); setOpeningBalance(String((isCreditType(account.type) || account.type === 'loan') ? Math.abs(account.opening_balance || 0) : account.opening_balance || 0)); setOpeningDate(account.opening_date || '')
    setStatementDay(String(account.statement_day || '')); setDueDay(String(account.due_day || '')); setNotes(account.notes || '')
    setCreditGroupId(account.credit_limit_group_id || ''); setLinkCreditAccountId(''); setAdjustment(''); setOpeningCorrection(''); setIsConfirmingDelete(false); setHistoryDeleteName('')
    setNewGroupName(''); setMemberSearch(''); setMemberResults([])
    setIsJointAccount(Boolean(account.secondary_owner_id)); setSecondaryOwnerId(account.secondary_owner_id || ''); setSecondaryOwnerLabel('')
    setLedgerCheckComplete(false)
    let active = true
    void (async () => {
      const { data: { user }, error: authError } = await supabase.auth.getUser()
      if (!active) return
      if (authError || !user) {
        setHasLedgerHistory(false); setLedgerCheckComplete(false); setMembers([]); setCreditGroups([]); setOtherCreditCards([]); setMemberLabels({})
        return
      }
      const [txResult,memberResult,groupResult,cardResult] = await Promise.all([
        supabase.from('transactions').select('id').or(`from_account_id.eq.${account.id},to_account_id.eq.${account.id}`).limit(1),
        supabase.from('account_members').select('id,profile_id,status,invited_by').eq('account_id',account.id),
        supabase.from('shared_credit_limit_groups').select('id,name,credit_limit,owner_id').eq('owner_id',user.id).order('name'),
        supabase.from('accounts').select('id,name,credit_limit_group_id,owner_id').eq('owner_id',user.id).in('type',['credit','credit_card','pay_later']).neq('id',account.id).order('name'),
      ])
      if (!active) return
      setHasLedgerHistory(Boolean(txResult.data?.length))
      setLedgerCheckComplete(!txResult.error)
      const nextMembers = (memberResult.data || []) as Member[]
      setMembers(nextMembers)
      setCreditGroups((groupResult.data || []) as CreditGroup[])
      setOtherCreditCards(((cardResult.data || []) as CreditCardOption[]).filter(card => !card.credit_limit_group_id))
      if (nextMembers.length) {
        const labels = await supabase.rpc('profile_labels', { p_profile_ids: nextMembers.map(member => member.profile_id) })
        const map: Record<string,string> = {}
        ;(labels.data || []).forEach((row: {id:string;full_name:string|null;username:string|null}) => { map[row.id] = row.full_name || row.username || 'RR Capital member' })
        setMemberLabels(map)
      } else setMemberLabels({})
      if (account.secondary_owner_id) {
        const label = await supabase.rpc('profile_labels', { p_profile_ids: [account.secondary_owner_id] })
        const row = (label.data || [])[0] as Profile | undefined
        setSecondaryOwnerLabel(row?.full_name || row?.username || 'RR Capital member')
      }
    })()
    return () => { active = false }
  }, [account,isOpen])

  useEffect(() => {
    const term = memberSearch.trim()
    if (!isOpen || term.length < 2) { setMemberResults([]); return }
    const timer = window.setTimeout(async () => {
      const [{ data: { user } }, result] = await Promise.all([supabase.auth.getUser(), supabase.rpc('search_users', { search_term: term })])
      if (!result.error) setMemberResults(((result.data || []) as Profile[]).filter(profile => profile.id !== user?.id && profile.id !== secondaryOwnerId && !members.some(member => member.profile_id === profile.id)).slice(0,5))
    }, 300)
    return () => window.clearTimeout(timer)
  }, [memberSearch,isOpen,secondaryOwnerId,members])

  const handleClose = (discard = false) => {
    if (!discard && dirty && !window.confirm('Discard your account changes and close the dialog?')) return
    onClose()
  }

  const handleUpdate = async (event: FormEvent) => {
    event.preventDefault(); if (!account || !ledgerCheckComplete || Number.isNaN(openingCorrectionDelta)) return
    setIsSubmitting(true)
    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) throw new Error('Not authenticated')
      if (isJointAccount && !secondaryOwnerId) throw new Error('Select a registered co-owner for this joint account.')
      let groupId: string | null = creditGroupId || null
      let newlyCreatedGroupId: string | null = null
      if (groupId && !creditGroups.some(group => group.id === groupId && group.owner_id === user.id)) {
        throw new Error('This shared credit pool is not owned by your account. Choose one of your own pools or use an individual credit limit.')
      }
      if (linkCreditAccountId && !otherCreditCards.some(card => card.id === linkCreditAccountId && card.owner_id === user.id)) {
        throw new Error('This card is not owned by your account and cannot be linked to your shared credit pool.')
      }
      if (isCreditType(type) && linkCreditAccountId) {
        const { data, error } = await supabase.from('shared_credit_limit_groups').insert({ owner_id:user.id,name:newGroupName.trim() || `${name} shared pool`,credit_limit:Number(creditLimit) }).select('id').single()
        if (error) throw error
        groupId = data.id; newlyCreatedGroupId = data.id
      }
      const payload: Record<string,unknown> = {
        p_account_id:account.id, p_name:name.trim(), p_type:type,
        p_institution:institution.trim() || null, p_card_network:isCreditType(type) ? cardNetwork || null : null, p_last_four:lastFour.trim() || null,
        p_credit_limit:isCreditType(type) ? Number(creditLimit || creditGroups.find(group => group.id === groupId)?.credit_limit || 0) : 0,
        p_credit_limit_group_id:isCreditType(type) ? groupId : null,
        p_statement_day:statementDay ? Number(statementDay) : null,
        p_due_day:dueDay ? Number(dueDay) : null, p_notes:notes.trim() || null,
        p_opening_balance:!hasLedgerHistory ? openingBalanceForAccountType(openingBalance,type) : Number(account.opening_balance || 0),
        p_opening_date:!hasLedgerHistory && openingDate ? openingDate : account.opening_date || null,
        p_adjustment:Math.round((Number(adjustment || 0) + (Number.isFinite(openingCorrectionDelta) ? openingCorrectionDelta : 0)) * 100) / 100, p_link_credit_account_id:linkCreditAccountId || null,
        p_secondary_owner_id:isJointAccount ? secondaryOwnerId : null,
      }
      const { error: updateError } = type === 'loan'
        ? await supabase.rpc('update_loan_account_details',{p_profile:payload,p_terms:loanTermsPayload(loanTerms)})
        : await supabase.rpc('update_account_profile_and_adjustment_with_secondary_owner', payload)
      if (updateError) {
        if (newlyCreatedGroupId) await supabase.from('shared_credit_limit_groups').delete().eq('id', newlyCreatedGroupId)
        throw updateError
      }

      if (memberResults.length > 0) { /* autocomplete is not itself an invitation */ }
      handleClose(true); onSuccess()
    } catch (error) {
      if (error && typeof error === 'object' && ('code' in error || 'status' in error || 'details' in error)) {
        alert(formatSupabaseFailure(logSupabaseFailure('account-update', error)))
      } else alert(safeCaughtErrorMessage(error,'Could not update this account. Check the details and try again.'))
    } finally { setIsSubmitting(false) }
  }

  const removeMember = async (member: Member) => {
    if (!window.confirm('Remove this joint account invitation or access?')) return
    const { error } = await supabase.from('account_members').delete().eq('id',member.id)
    if (error) { alert(safeCaughtErrorMessage(error,'Could not remove this co-owner.')); return }
    setMembers(rows => rows.filter(item => item.id !== member.id))
  }

  const handleDelete = async () => {
    if (!account || !ledgerCheckComplete) {
      setIsConfirmingDelete(false)
      return
    }
    setIsSubmitting(true)
    try {
      if (hasLedgerHistory) {
        // Server checks the typed name and refuses shared or cross-user links; nothing is removed on refusal.
        const { error } = await supabase.rpc('delete_account_with_history', { p_account_id: account.id, p_confirm_name: historyDeleteName })
        if (error) throw error
      } else {
        const { error } = await supabase.from('accounts').delete().eq('id',account.id)
        if (error) throw error
      }
      handleClose(true); onSuccess()
    } catch (error) { alert(safeCaughtErrorMessage(error,'Could not delete this account. Linked financial history is preserved.')); setIsConfirmingDelete(false) }
    finally { setIsSubmitting(false) }
  }

  if (!isOpen || !account) return null
  const credit = isCreditType(type)
  const sharingValue = creditGroupId ? `group:${creditGroupId}` : linkCreditAccountId ? `card:${linkCreditAccountId}` : ''
  return createPortal(<div className="account-create-overlay fixed inset-0 z-[120]">
    <div role="dialog" aria-modal="true" aria-labelledby="edit-account-title" className="account-create-modal account-edit-modal"><ModalSelectionMotion selectionKey={ledgerCheckComplete?`${type}:${sharingValue}:${isJointAccount}:${isConfirmingDelete}`:undefined}>
      <header className="account-create-header">
        <div><p className="account-create-eyebrow">Your money, connected</p><h2 id="edit-account-title">Edit account</h2></div>
        <button type="button" onClick={() => handleClose()} aria-label="Close" disabled={isSubmitting} className="account-create-close"><X size={20} /></button>
      </header>
      {isConfirmingDelete ? <>
        <div className="account-create-body account-edit-confirm">
          <AlertTriangle size={32} /><h3>Delete this account?</h3>
          {hasLedgerHistory ? <>
            <p>This permanently removes <strong>{account?.name}</strong> and every ledger entry on it. Transfers with other accounts are removed from both sides, which changes those accounts' balances. This cannot be undone.</p>
            <label className="account-create-field"><span>Type the account name to confirm</span><input type="text" value={historyDeleteName} onChange={event => setHistoryDeleteName(event.target.value)} disabled={isSubmitting} autoComplete="off" /></label>
          </> : <p>Accounts with linked financial history cannot be deleted.</p>}
        </div>
        {/* Separate keys: reusing this button's DOM node would turn a Cancel click into a submit of the edit form. */}
        <footer key="confirm-delete" className="account-create-footer account-edit-footer">
          <button type="button" disabled={isSubmitting} onClick={() => setIsConfirmingDelete(false)} className="account-edit-cancel">Cancel</button>
          <button type="button" onClick={() => void handleDelete()} disabled={isSubmitting || (hasLedgerHistory && historyDeleteName.trim() !== (account?.name || '').trim())} className="account-edit-confirm-delete">{isSubmitting ? <Loader2 size={19} className="animate-spin" /> : 'Delete account'}</button>
        </footer>
      </> : <>
        <form id="edit-account-form" onSubmit={event => void handleUpdate(event)} className="account-create-body">
          <div className="account-create-grid">
            <label data-fm-motion="account-field" className="account-create-field"><span>Account type</span><span className="account-create-select">
              <AppSelect aria-label="Account type" disabled={!ledgerCheckComplete || hasLedgerHistory || isSubmitting} title={hasLedgerHistory ? 'Type is locked after transactions to preserve account history.' : undefined} value={type} onChange={event => { setType(event.target.value); setCreditGroupId(''); setLinkCreditAccountId('') }}>
                {Array.from(new Set([account.type,'bank','savings','cash','wallet','credit_card','credit','pay_later','loan'])).map(value => <option key={value} value={value}>{value.replace(/_/g,' ')}</option>)}
              </AppSelect><ChevronDown size={16} />
            </span></label>
            <Field label="Account name" value={name} onChange={setName} disabled={isSubmitting} required />
            {ledgerCheckComplete && !hasLedgerHistory ? <>
              <Field label={credit || type === 'loan' ? 'Starting outstanding' : 'Starting balance'} type="number" step="0.01" value={openingBalance} onChange={setOpeningBalance} disabled={isSubmitting} />
              <Field label="Start tracking from" type="date" max={toIndiaDateInputValue()} value={openingDate} onChange={setOpeningDate} disabled={isSubmitting} />
            </> : <>
              <div className="account-create-field"><span>Current balance</span><output className="account-edit-balance">{formatINR(account.balance)}</output></div>
              <label data-fm-motion="account-field" className="account-create-field"><span>Correct starting balance to</span><span className="account-create-money"><IndianRupee size={15} /><input type="number" step="0.01" value={openingCorrection} disabled={!ledgerCheckComplete || isSubmitting} onChange={event => setOpeningCorrection(event.target.value)} placeholder={account.opening_balance ? formatINR(Math.abs(account.opening_balance)) : 'Starting balance'} aria-describedby="account-opening-correction-help" /></span></label>
              <p id="account-opening-correction-help" className={openingCorrection.trim() ? 'account-edit-help' : 'sr-only'}>{Number.isNaN(openingCorrectionDelta) ? 'Enter a valid starting balance.' : `Posts a correction of ${formatINR(openingCorrectionDelta)} as a dated ledger entry; existing transactions stay unchanged.`}</p>
              <label data-fm-motion="account-field" className="account-create-field"><span>Current balance adjustment</span><span className="account-create-money"><IndianRupee size={15} /><input type="number" step="0.01" value={adjustment} disabled={!ledgerCheckComplete || isSubmitting} onChange={event => setAdjustment(event.target.value)} placeholder="+ / -" aria-describedby="account-adjustment-help" /></span></label>
            </>}
            <ModalPresence animate={ledgerCheckComplete} show={credit} className="account-motion-pair">
              <Field label="Credit limit" type="number" min="0" step="0.01" required value={creditLimit} onChange={setCreditLimit} disabled={isSubmitting} />
              <label data-fm-motion="account-field" className="account-create-field"><span>Credit limit sharing</span><span className="account-create-select">
                <AppSelect aria-label="Credit limit sharing" value={sharingValue} disabled={isSubmitting} title="Linked cards use one combined credit limit." onChange={event => {
                  const value=event.target.value
                  const groupId=value.startsWith('group:') ? value.slice(6) : ''
                  setCreditGroupId(groupId)
                  setLinkCreditAccountId(value.startsWith('card:') ? value.slice(5) : '')
                  const group=creditGroups.find(item=>item.id===groupId)
                  if(group) setCreditLimit(String(group.credit_limit))
                }}>
                  <option value="">Individual limit</option>
                  {creditGroups.length>0 && <optgroup label="Existing shared limits">{creditGroups.map(group=><option key={group.id} value={`group:${group.id}`}>{group.name}</option>)}</optgroup>}
                  {otherCreditCards.length>0 && <optgroup label="Share with a card">{otherCreditCards.map(card=><option key={card.id} value={`card:${card.id}`}>{card.name}</option>)}</optgroup>}
                </AppSelect><ChevronDown size={16} />
              </span></label>
            </ModalPresence>
          </div>
          {type === 'loan' && <ModalDisclosure className="account-create-details" summary={<>Loan terms &amp; repayment plan <ChevronDown size={16}/></>}><LoanTermsFields includeOriginal value={loanTerms} onChange={setLoanTerms} dueDay={dueDay} onDueDay={setDueDay} statementDay={statementDay} onStatementDay={setStatementDay} disabled={isSubmitting}/></ModalDisclosure>}
          <p id="account-adjustment-help" className={adjustment || (!hasLedgerHistory && ledgerCheckComplete) ? 'account-edit-help' : 'sr-only'}>Balance changes are recorded in the ledger; existing transactions stay unchanged.</p>
          {!ledgerCheckComplete && <p className="account-edit-help" role="status">Account history is being checked. Reopen this form if the check cannot complete.</p>}

          <ModalDisclosure className="account-create-details" summary={<>Optional details <ChevronDown size={16}/></>}>
            <div className="account-create-grid account-create-extras">
              <Field label="Bank / issuer" value={institution} onChange={setInstitution} placeholder="For identifying this account" disabled={isSubmitting} />
              <Field label="Last 4 digits (optional)" value={lastFour} onChange={value=>setLastFour(value.replace(/\D/g,'').slice(0,4))} placeholder="1234" disabled={isSubmitting} />
              <ModalPresence animate={ledgerCheckComplete} show={credit}><Field label="Card network" value={cardNetwork} onChange={setCardNetwork} placeholder="Visa, RuPay..." disabled={isSubmitting} /></ModalPresence>
              <div className="account-create-billing"><Field label="Statement day" type="number" min="1" max="31" value={statementDay} onChange={setStatementDay} placeholder="1-31" disabled={isSubmitting} /><Field label="Payment due day" type="number" min="1" max="31" value={dueDay} onChange={setDueDay} placeholder="1-31" disabled={isSubmitting} /></div>
              <label className="account-create-field account-create-notes"><span>Notes</span><textarea rows={2} value={notes} onChange={event=>setNotes(event.target.value)} placeholder="Anything you want to remember" disabled={isSubmitting} /></label>
              <ModalPresence animate={ledgerCheckComplete} show={Boolean(credit && linkCreditAccountId)}><Field label="New shared pool name" value={newGroupName} onChange={setNewGroupName} placeholder={`${name} shared pool`} disabled={isSubmitting} /></ModalPresence>
            </div>
          </ModalDisclosure>

          <ModalDisclosure className="account-create-details" summary={<>Ownership &amp; access <span className="account-edit-status"><ModalChangeText text={isJointAccount ? 'Joint' : 'Personal'}/></span><ChevronDown size={16}/></>}>
            <section className="account-create-joint account-edit-ownership">
              <label className="account-create-check"><input type="checkbox" checked={isJointAccount} disabled={isSubmitting} onChange={event=>{setIsJointAccount(event.target.checked);if(!event.target.checked){setSecondaryOwnerId('');setSecondaryOwnerLabel('')}}} /><Users size={17} /><span>Joint Account</span></label>
              <ModalPresence animate={ledgerCheckComplete} show={isJointAccount}><div className="account-create-member">
                {secondaryOwnerId ? <div className="account-create-member-selected"><span>{secondaryOwnerLabel || 'Selected co-owner'}</span><button type="button" disabled={isSubmitting} onClick={()=>{setSecondaryOwnerId('');setSecondaryOwnerLabel('')}} className="account-edit-text-action">Change</button></div> : <>
                  <label className="account-create-member-search"><Search size={17} /><input aria-label="Search registered co-owner" value={memberSearch} onChange={event=>setMemberSearch(event.target.value)} placeholder="Search registered co-owner" disabled={isSubmitting} /></label>
                  {memberResults.length>0 && <div className="rr-menu-surface account-create-member-results">{memberResults.map(profile=><button type="button" key={profile.id} onClick={()=>{setSecondaryOwnerId(profile.id);setSecondaryOwnerLabel(profile.full_name || profile.username || 'RR Capital member');setMemberSearch('');setMemberResults([])}}><span>{profile.full_name || profile.username || 'RR Capital member'}</span><small>{profile.username ? `@${profile.username}` : ''}</small></button>)}</div>}
                </>}
                <p>The co-owner gets access after accepting your invitation.</p>
              </div></ModalPresence>
              {members.length>0 && <div className="account-edit-members"><p>Account invitations and members</p>{members.map(member=><div key={member.id}><span>{memberLabels[member.profile_id] || 'RR Capital member'} <small>{member.status.toLowerCase()}</small></span><button type="button" disabled={isSubmitting} onClick={()=>void removeMember(member)} className="account-edit-text-action">Remove</button></div>)}</div>}
            </section>
          </ModalDisclosure>
        </form>
        <footer key="edit-account" className="account-create-footer account-edit-footer">
          <button type="submit" form="edit-account-form" disabled={isSubmitting || !ledgerCheckComplete}>{isSubmitting ? <><Loader2 size={19} className="animate-spin" />Saving...</> : 'Save account'}</button>
          <button type="button" onClick={()=>setIsConfirmingDelete(true)} disabled={isSubmitting || !ledgerCheckComplete} aria-label="Delete account" title={hasLedgerHistory ? 'Delete the account and its ledger history (type the name to confirm).' : !ledgerCheckComplete ? 'Checking linked transactions.' : 'Delete account'} className="account-edit-delete"><Trash2 size={18} /></button>
        </footer>
      </>}
    </ModalSelectionMotion></div>
  </div>, document.body)
}

function Field({label,value,onChange,type='text',placeholder,min,max,step,disabled,required}:{label:string;value:string;onChange:(value:string)=>void;type?:string;placeholder?:string;min?:string;max?:string;step?:string;disabled?:boolean;required?:boolean}) {
  const Control=type==='date'?DateInput:'input'
  return <label data-fm-motion="account-field" className="account-create-field"><span><ModalChangeText text={label}/></span><Control aria-label={label} type={type} min={min} max={max} step={step} value={value} onChange={event=>onChange(event.target.value)} placeholder={placeholder} disabled={disabled} required={required} /></label>
}
