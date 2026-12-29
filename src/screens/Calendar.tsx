import AppSelect from '../components/ui/AppSelect'
import InfoHint from '../components/ui/InfoHint'
import { formatINR } from '../lib/formatCurrency'
import DateInput from '../components/ui/DateInput'
import FinancialModal from '../components/ui/FinancialModal'
import {ModalPresence} from '../components/ui/ModalSelectionMotion'
import ModalChangeText from '../components/ui/ModalChangeText'
import AnimatedNumber from '../components/motion/AnimatedNumber'
import React, { useState, useEffect, useRef, useCallback } from 'react'
import { Calendar as CalendarIcon, Plus, ChevronLeft, ChevronRight, IndianRupee, Loader2, CalendarDays, X, Wallet, Trash2, Search, Users, User, UserPlus, ArrowUpRight, ArrowRightLeft, History } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { usePageOwnerId, usePageSnapshot } from '../lib/pageData'
import { safeBackendErrorMessage, safeCaughtErrorMessage } from '../lib/safeErrorMessages'
import { useModalBack } from '../lib/useModalBack'
import { formatIndiaDate, indiaDateInputToIso, monthlyInstallmentDate, toIndiaDateInputValue } from '../lib/financeDate'
import InstallmentHistoryModal from '../components/InstallmentHistoryModal'
import { solveEmiPlan, type EmiPlan, type EmiPlanInput } from '../lib/emiPlan'
import { format } from 'date-fns'
import PageHeader from '../components/PageHeader'
import LiquidGlassSwitcher from '../components/ui/LiquidGlassSwitcher'
import { liquidGlassItemProps } from '../components/ui/liquidGlassSwitcherItem'

interface EMI {
  id: string
  name: string
  amount: number
  start_date: string
  end_date: string | null
  account_id: string | null
  initiator_account_id: string | null
  credit_account_id: string | null
  status: string
  type: string
  owner_id: string
  counterparty_profile_id: string | null
  related_obligation_id: string | null
  owner_months_paid: number
  counterparty_months_paid: number
}

interface SearchEntity {
  id: string
  name: string
  subtitle: string
  type: 'profile' | 'contact'
}

const monthIndex = (value: string) => {
  const [year, month] = value.split('-').map(Number)
  return year * 12 + month - 1
}

type EmiField = 'total' | 'monthly' | 'months' | 'start' | 'end'
const EMI_FIELDS: EmiField[] = ['total', 'monthly', 'months', 'start', 'end']
const planValue = (plan: EmiPlan, field: EmiField) => {
  if (field === 'total') return String(plan.total)
  if (field === 'monthly') return String(plan.monthly)
  if (field === 'months') return String(plan.months)
  return field === 'start' ? plan.start : plan.end
}

export default function Calendar() {
  const currentUserId=usePageOwnerId()
  const loadEngineData=useCallback(async()=>{
    const [accountResult,contactResult,emiResult]=await Promise.all([
      supabase.from('accounts').select('id,name,type').order('name'),
      supabase.from('contacts').select('id,name').eq('owner_id',currentUserId).order('name').limit(10),
      supabase.from('recurring_emis').select('*').or(`owner_id.eq.${currentUserId},counterparty_profile_id.eq.${currentUserId}`).order('start_date'),
    ])
    for(const result of [accountResult,contactResult,emiResult]) if(result.error) throw result.error
    return {accounts:accountResult.data || [],emis:(emiResult.data || []) as EMI[],myContacts:(contactResult.data || []).map(contact=>({id:contact.id,name:contact.name,subtitle:'Shadow Contact',type:'contact' as const}))}
  },[currentUserId])
  const {data,isLoading,refresh:fetchEngineData}=usePageSnapshot('calendar',loadEngineData)
  const accounts=data?.accounts || [],emis=data?.emis || [],myContacts=data?.myContacts || []
  
  const [currentDate, setCurrentDate] = useState(() => new Date(`${toIndiaDateInputValue()}T12:00:00`))
  const [selectedDay, setSelectedDay] = useState(() => Number(toIndiaDateInputValue().slice(-2)))
  
  const [isAddModalOpen, setIsAddModalOpen] = useState(false)
  const [payEmiData, setPayEmiData] = useState<{emi: EMI, role: 'p2p' | 'bank', currentMonth: number} | null>(null)
  const [historyEmi, setHistoryEmi] = useState<EMI | null>(null)
  const [bankInstallments, setBankInstallments] = useState<Array<{ installment_number: number; due_date: string; status: string }>>([])
  const bankPaymentRequestId = useRef<string | null>(null)
  const peerPaymentRequestId = useRef<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  
  const [emiType, setEmiType] = useState<'personal' | 'lent' | 'borrowed'>('personal')
  const [newEmi, setNewEmi] = useState({ name: '', amount: '', account_id: '', credit_account_id: '' })
  const [principal, setPrincipal] = useState('')
  const [processingFee, setProcessingFee] = useState('')
  const [startDate, setStartDate] = useState<Date | undefined>()
  const [endDate, setEndDate] = useState<Date | undefined>()
  const [emiMonths, setEmiMonths] = useState('')
  // Fields the calculator filled in (not typed), so a later edit can replace them.
  const [emiDerived, setEmiDerived] = useState<Set<EmiField>>(() => new Set())
  const [payAccountId, setPayAccountId] = useState('')
  const initialPayAccount = useRef('')
  const [payCharges,setPayCharges] = useState('')
  const payingLoan = Boolean(payEmiData?.role==='bank' && accounts.some(account=>account.id===payEmiData.emi.credit_account_id && account.type==='loan'))
  const [payDate, setPayDate] = useState(() => toIndiaDateInputValue())
  const payFormDirty = Boolean(payCharges !== '' || payAccountId !== initialPayAccount.current || payDate !== toIndiaDateInputValue())

  const [searchQuery, setSearchQuery] = useState('')
  const [isSearching, setIsSearching] = useState(false)
  const [isFocused, setIsFocused] = useState(false)
  const [searchResults, setSearchResults] = useState<SearchEntity[]>([])
  const [selectedEntity, setSelectedEntity] = useState<SearchEntity | null>(null)
  const [newShadowName, setNewShadowName] = useState('')
  
  const popoverRef = useRef<HTMLElement>(null)
  const resetEmiForm = () => {
    setEmiType('personal')
    setNewEmi({ name: '', amount: '', account_id: accounts[0]?.id || '', credit_account_id: '' })
    setPrincipal('')
    setProcessingFee('')
    setStartDate(undefined)
    setEndDate(undefined)
    setEmiMonths('')
    setEmiDerived(new Set())
    setSelectedEntity(null)
    setNewShadowName('')
    setSearchQuery('')
    setSearchResults([])
    setIsFocused(false)
  }
  const emiFormDirty = Boolean(
    newEmi.name || newEmi.amount || principal || processingFee || selectedEntity || newShadowName || searchQuery ||
    emiType !== 'personal' || newEmi.account_id !== (accounts[0]?.id || '') || newEmi.credit_account_id ||
    startDate || endDate || emiMonths
  )
  useModalBack(isAddModalOpen, () => { resetEmiForm(); setIsAddModalOpen(false) }, emiFormDirty, 'Discard this recurring payment form?')
  useModalBack(!!payEmiData, () => setPayEmiData(null), payFormDirty, 'Discard this payment form?')

  useEffect(()=>{if(accounts.length) setNewEmi(current=>current.account_id?current:{...current,account_id:accounts[0].id})},[accounts])

  useEffect(() => {
    if (!searchQuery.trim()) { setSearchResults([]); return }
    if (selectedEntity || newShadowName === searchQuery) return

    let active = true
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
        if (active) setSearchResults(combined)
      } catch { if (active) setSearchResults([]) } finally { if (active) setIsSearching(false) }
    }, 250)
    return () => { active = false; clearTimeout(delayDebounceFn) }
  }, [searchQuery, selectedEntity, newShadowName, currentUserId])

  const emiValues = (): Record<EmiField, string> => ({
    total: principal,
    monthly: newEmi.amount,
    months: emiMonths,
    start: startDate ? format(startDate, 'yyyy-MM-dd') : '',
    end: endDate ? format(endDate, 'yyyy-MM-dd') : '',
  })
  // Fields left out of `only` are ignored, so the calculator can use just what the user typed.
  const toPlanInput = (values: Record<EmiField, string>, only?: Set<EmiField>): EmiPlanInput => {
    const pick = (field: EmiField) => (only && !only.has(field)) || values[field].trim() === '' ? null : values[field]
    const amount = (field: 'total' | 'monthly' | 'months') => { const value = pick(field); return value === null ? null : Number(value) }
    return { total: amount('total'), monthly: amount('monthly'), months: amount('months'), start: pick('start'), end: pick('end') }
  }
  const writeEmiField = (field: EmiField, value: string) => {
    if (field === 'total') setPrincipal(value)
    else if (field === 'monthly') setNewEmi(current => ({ ...current, amount: value }))
    else if (field === 'months') setEmiMonths(value)
    else if (field === 'start') setStartDate(value ? new Date(`${value}T12:00:00`) : undefined)
    else setEndDate(value ? new Date(`${value}T12:00:00`) : undefined)
  }
  // Writes one edited field, then fills in whichever fields the typed ones determine.
  const changeEmiField = (field: EmiField, value: string) => {
    const values = { ...emiValues(), [field]: value }
    const known = new Set<EmiField>(EMI_FIELDS.filter(name => name !== field && !emiDerived.has(name) && values[name].trim() !== ''))
    if (value.trim() !== '') known.add(field)
    const result = solveEmiPlan(toPlanInput(values, known))
    const derived = new Set<EmiField>()
    writeEmiField(field, value)
    for (const name of EMI_FIELDS) {
      if (known.has(name)) continue
      if (result.ok) { writeEmiField(name, planValue(result.plan, name)); derived.add(name) }
      else if (emiDerived.has(name)) writeEmiField(name, '')
    }
    setEmiDerived(derived)
  }
  const emiPlanView = solveEmiPlan(toPlanInput(emiValues()))
  const emiHasInput = Boolean(principal || newEmi.amount || emiMonths || endDate)
  const emiSummary = emiPlanView.ok
    ? `${formatINR(emiPlanView.plan.monthly, 2)} × ${emiPlanView.plan.months} months = ${formatINR(emiPlanView.plan.repayable, 2)}${emiPlanView.plan.interest > 0 ? ` (${formatINR(emiPlanView.plan.interest, 2)} more than the principal)` : ''} · ${formatIndiaDate(emiPlanView.plan.start)} to ${formatIndiaDate(emiPlanView.plan.end)}`
    : emiHasInput ? emiPlanView.message : ''

  const handleAddEMI = async (e: React.FormEvent) => {
    e.preventDefault()
    const planResult = solveEmiPlan(toPlanInput(emiValues()))
    if (!planResult.ok) return alert(planResult.message)
    const plan = planResult.plan
    if (emiType !== 'personal' && !selectedEntity && !newShadowName.trim()) return alert('Select a person or choose Add as private contact below the search field.')
    setIsSubmitting(true)

    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) throw new Error("Not authenticated")

      if (emiType === 'personal') {
        const payload = {
          owner_id: user.id, type: 'personal', name: newEmi.name,
          amount: plan.monthly, start_date: plan.start, end_date: plan.end,
          initiator_account_id: newEmi.account_id || null, status: 'ACTIVE', owner_months_paid: 0,
          counterparty_months_paid: 0, credit_account_id: newEmi.credit_account_id || null
        }
        const { error } = await supabase.from('recurring_emis').insert(payload)
        if (error) throw error
      } else {
        let finalShadowContactId = null
        let finalProfileId = null

        if (selectedEntity) {
          if (selectedEntity.type === 'profile') finalProfileId = selectedEntity.id
          if (selectedEntity.type === 'contact') finalShadowContactId = selectedEntity.id
        } else if (newShadowName.trim()) {
          const contactId = crypto.randomUUID(), name = newShadowName.trim()
          const { error: contactError } = await supabase.from('contacts').insert({ id: contactId, owner_id: user.id, name })
          if (contactError) throw contactError
          finalShadowContactId = contactId
          setSelectedEntity({ id: contactId, name, subtitle: 'Private contact', type: 'contact' })
          setNewShadowName('')
          setSearchQuery('')
        }

        const { error: rpcError } = await supabase.rpc('propose_p2p_emi', {
          p_owner_id: user.id, p_counterparty_profile_id: finalProfileId, p_shadow_contact_id: finalShadowContactId,
          p_account_id: newEmi.account_id, p_type: emiType, p_name: newEmi.name,
          // The peer's debt is what the installments repay, interest included, so the last payment fits it.
          p_total_principal: plan.repayable, p_processing_fee: parseFloat(processingFee || '0'),
          p_monthly_amount: plan.monthly, p_start_date: plan.start, p_end_date: plan.end
        })
        if (rpcError) throw rpcError
      }

      window.dispatchEvent(new Event('rr:financial-data-changed'))
      setIsAddModalOpen(false)
      resetEmiForm()
      fetchEngineData()
    } catch (error) { alert(safeCaughtErrorMessage(error, 'Could not save this recurring payment. Check the details and try again.')) } finally { setIsSubmitting(false) }
  }

  const handlePayInstallment = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!payEmiData || !payAccountId) return
    setIsSubmitting(true)

    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) throw new Error("Not authenticated")

      const secureDate = indiaDateInputToIso(payDate)
      const { emi, role, currentMonth } = payEmiData

      if (role === 'p2p' && emi.related_obligation_id) {
        peerPaymentRequestId.current ||= crypto.randomUUID()
        const { error: escrowError } = await supabase.rpc('request_settlement', {
          p_request_id: peerPaymentRequestId.current,
          p_obligation_id: emi.related_obligation_id,
          p_source_account_id: payAccountId,
          p_amount: Number(emi.amount),
          p_expected_month: currentMonth,
          p_transaction_date: payDate
        })
        if (escrowError) throw escrowError
        peerPaymentRequestId.current = null
        alert("Payment request sent to Escrow! Waiting for receiver to approve.")
      } else if (role === 'bank') {
        bankPaymentRequestId.current ||= crypto.randomUUID()
        if (payingLoan && (payCharges.trim()==='' || !Number.isFinite(Number(payCharges)) || Number(payCharges)<0 || Number(payCharges)>Number(emi.amount))) throw new Error('Enter the interest and fees included in this payment, or enter 0.')
        const { error } = await supabase.rpc(payingLoan?'pay_loan_installment':'pay_bank_emi', {
          p_request_id: bankPaymentRequestId.current,
          p_emi_id: emi.id,
          p_account_id: payAccountId,
          p_expected_month: currentMonth,
          p_created_at: secureDate,
          ...(payingLoan?{p_interest_and_fees:Number(payCharges)}:{})
        })
        if (error) throw error
        bankPaymentRequestId.current = null
      } else {
        throw new Error('This peer payment has no linked debt. Refresh the EMI and check its setup before paying.')
      }

      window.dispatchEvent(new Event('rr:financial-data-changed'))
      setPayEmiData(null); setPayAccountId(''); setPayDate(toIndiaDateInputValue())
      fetchEngineData()
    } catch (err) { alert(safeCaughtErrorMessage(err, 'Could not record this installment. Refresh the schedule and try again.')) } finally { setIsSubmitting(false) }
  }

  const handleDelete = async (id: string) => {
    if (!confirm('Cancel this recurring payment?')) return
    try {
      const { error } = await supabase.rpc('cancel_owned_emi', { p_emi_id: id })
      if (error) throw error
      window.dispatchEvent(new Event('rr:financial-data-changed'))
      fetchEngineData()
    } catch (err: any) {
      alert(safeCaughtErrorMessage(err, 'Unable to cancel this recurring payment. Refresh the schedule and try again.'))
    }
  }

  const openEmiPayment = async (emi: EMI, role: 'p2p' | 'bank', nextMonth: number) => {
    bankPaymentRequestId.current = crypto.randomUUID()
    peerPaymentRequestId.current = crypto.randomUUID()
    setBankInstallments([])
    const preferredAccount = currentUserId === emi.owner_id ? emi.initiator_account_id || emi.account_id || '' : ''
    initialPayAccount.current = accounts.some(account => account.id === preferredAccount) ? preferredAccount : ''
    setPayAccountId(initialPayAccount.current)
    setPayDate(toIndiaDateInputValue())
    setPayEmiData({ emi, role, currentMonth: nextMonth })
    setPayCharges('')
    if (emi.type !== 'personal' || role !== 'bank') return
    const { data, error } = await supabase.rpc('list_installment_occurrences', {
      p_schedule_kind: 'BANK_EMI', p_schedule_id: emi.id
    })
    if (error) {
      alert(safeBackendErrorMessage(error, 'Could not load this payment schedule. Refresh and try again.'))
      setPayEmiData(null)
      return
    }
    const choices = (data || []) as Array<{ installment_number: number; due_date: string; status: string }>
    setBankInstallments(choices)
    const firstUnpaid = choices.find(item => item.status !== 'PAID'
      && (item.status !== 'UNCONFIRMED' || item.due_date >= toIndiaDateInputValue()))
    if (firstUnpaid) setPayEmiData({ emi, role, currentMonth: firstUnpaid.installment_number })
  }

  const daysInMonth = new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 0).getDate()
  const firstDayOfMonth = new Date(currentDate.getFullYear(), currentDate.getMonth(), 1).getDay()
  const monthName = currentDate.toLocaleString('default', { month: 'long' })
  const year = currentDate.getFullYear()
  const today = toIndiaDateInputValue()

  const prevMonth = () => {
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1))
    setSelectedDay(1)
  }
  const nextMonth = () => {
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1))
    setSelectedDay(1)
  }

  const getEmisOnDay = (day: number) => {
    const targetDate = `${year}-${String(currentDate.getMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    return emis.filter(emi => {
      if (emi.status !== 'ACTIVE') return false
      const monthOffset = monthIndex(`${year}-${String(currentDate.getMonth() + 1).padStart(2, '0')}-01`) - monthIndex(emi.start_date)
      if (monthOffset < 0) return false
      const dueDate = monthlyInstallmentDate(emi.start_date, monthOffset + 1)
      return dueDate === targetDate && (!emi.end_date || dueDate <= emi.end_date)
    })
  }

  const totalMonthlyObligation = emis.reduce((sum, emi) => {
    if (emi.status !== 'ACTIVE') return sum
    const monthOffset = monthIndex(`${year}-${String(currentDate.getMonth() + 1).padStart(2, '0')}-01`) - monthIndex(emi.start_date)
    if (monthOffset < 0) return sum
    const dueDate = monthlyInstallmentDate(emi.start_date, monthOffset + 1)
    const displayedMonth = `${year}-${String(currentDate.getMonth() + 1).padStart(2, '0')}-`
    if (!dueDate.startsWith(displayedMonth) || (emi.end_date && dueDate > emi.end_date)) return sum
    return sum + Number(emi.amount)
  }, 0)

  return (
    <div className="page-shell relative w-full max-w-6xl mx-auto animate-in fade-in duration-300 pb-32">
      <PageHeader actionInToolbar title="Calendar & EMIs" description="Track your recurring payments and P2P obligations" icon={<CalendarIcon className="text-indigo-400" />} action={<button onClick={() => setIsAddModalOpen(true)} className="flex w-full items-center justify-center rounded-xl bg-indigo-500 px-4 py-3 font-bold text-white transition-all hover:bg-indigo-400 sm:w-auto sm:py-2">
          <Plus className="w-4 h-4 mr-2" /> Add Recurring
        </button>} />

      {isLoading ? (
        <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 text-indigo-500 animate-spin" /></div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          
          <div className="lg:col-span-2 bg-white/5 border border-white/10 rounded-2xl sm:rounded-3xl p-3 sm:p-6 backdrop-blur-md">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-lg sm:text-2xl font-bold text-slate-200">{monthName} {year}</h2>
              <div className="flex space-x-2">
                <button type="button" aria-label="Previous month" onClick={prevMonth} className="p-1.5 sm:p-2 bg-white/5 hover:bg-white/10 rounded-xl transition-colors border border-white/10"><ChevronLeft className="w-4 h-4 sm:w-5 sm:h-5" /></button>
                <button type="button" aria-label="Next month" onClick={nextMonth} className="p-1.5 sm:p-2 bg-white/5 hover:bg-white/10 rounded-xl transition-colors border border-white/10"><ChevronRight className="w-4 h-4 sm:w-5 sm:h-5" /></button>
              </div>
            </div>

            <p className="sm:hidden text-xs text-slate-500 mb-2">Tap a date to see its scheduled payments.</p>
            <div className="grid grid-cols-7 gap-1 sm:gap-2">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => <div key={day} className="text-center text-[9px] sm:text-xs font-bold text-slate-500 uppercase tracking-wider mb-1 sm:mb-2">{day}</div>)}
              {Array.from({ length: firstDayOfMonth }, (_, i) => i).map(pad => <div key={`pad-${pad}`} className="h-10 sm:h-24 rounded-lg sm:rounded-2xl bg-white/2 border border-white/5 opacity-50" />)}
              {Array.from({ length: daysInMonth }, (_, i) => i + 1).map(day => {
                const dayEmis = getEmisOnDay(day)
                const isToday = `${year}-${String(currentDate.getMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}` === today
                const isSelected = selectedDay === day
                return (
                  <button key={day} type="button" aria-pressed={isSelected} aria-label={`${monthName} ${day}${dayEmis.length ? `, ${dayEmis.length} scheduled ${dayEmis.length === 1 ? 'payment' : 'payments'}` : ''}`} onClick={() => setSelectedDay(day)} className={`h-10 sm:h-24 min-w-0 rounded-lg sm:rounded-2xl p-1 sm:p-2 flex flex-col text-left transition-all border ${isSelected ? 'bg-indigo-500/20 border-indigo-400 ring-1 ring-indigo-400/50' : isToday ? 'bg-indigo-500/10 border-indigo-500/40' : 'bg-black/20 border-white/5 hover:bg-white/5'}`}>
                    <span className={`text-xs sm:text-sm font-bold ${isToday || isSelected ? 'text-indigo-400' : 'text-slate-400'} self-center sm:self-start`}>{day}</span>
                    {dayEmis.length > 0 && <span className="sm:hidden mt-0.5 mx-auto text-[8px] leading-3 font-bold text-rose-400">{dayEmis.length} due</span>}
                    <div className="hidden sm:flex flex-1 overflow-y-auto space-y-1 flex-col hide-scrollbar">
                      {dayEmis.map(emi => (
                        <div key={emi.id} className="text-[10px] leading-tight font-semibold bg-rose-500/20 text-rose-300 p-1 rounded-md border border-rose-500/30 truncate" title={`${emi.name}: ₹${emi.amount}`}>
                          {emi.name}
                        </div>
                      ))}
                    </div>
                  </button>
                )
              })}
            </div>
            <div className="sm:hidden mt-4 border-t border-white/10 pt-4">
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-bold text-sm">{monthName} {selectedDay}</h3>
                <span className="text-xs text-slate-500">{getEmisOnDay(selectedDay).length} due</span>
              </div>
              {getEmisOnDay(selectedDay).length ? <div className="space-y-2">{getEmisOnDay(selectedDay).map(emi => (
                <div key={emi.id} className="flex items-center justify-between gap-3 rounded-xl bg-rose-500/10 border border-rose-500/20 px-3 py-2.5">
                  <span className="min-w-0 truncate text-sm font-medium">{emi.name}</span>
                  <span className="shrink-0 flex items-center text-sm font-bold text-rose-400"><IndianRupee className="w-3.5 h-3.5" />{<AnimatedNumber value={Number(Number(emi.amount))} format={(_motionAmount) => _motionAmount.toLocaleString('en-IN')} />}</span>
                </div>
              ))}</div> : <p className="text-sm text-slate-500">No scheduled payments on this date.</p>}
            </div>
          </div>

          <div className="flex flex-col space-y-6">
            <div className="surface-panel rounded-3xl border-indigo-500/20 bg-indigo-500/10 p-6">
              <h3 className="text-sm font-bold text-indigo-400 uppercase tracking-wider mb-1">Total {monthName} Outflow</h3>
              <div className="flex items-center text-3xl font-black text-white">
                <IndianRupee className="w-6 h-6 text-white/50 mr-1" />
                {<AnimatedNumber value={Number(totalMonthlyObligation)} format={(_motionAmount) => _motionAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })} />}
              </div>
            </div>

            <div className="surface-panel rounded-3xl p-6 flex-1">
              <div className="flex items-center mb-6 border-b border-white/10 pb-4">
                <div className="w-8 h-8 rounded-full bg-rose-500/20 flex items-center justify-center mr-3 border border-rose-500/20"><CalendarDays className="w-4 h-4 text-rose-400" /></div>
                <h2 className="text-lg font-bold text-slate-200">Active EMIs</h2>
              </div>
              
              <div className="space-y-4">
                {emis.filter(e => e.status === 'ACTIVE').map(emi => {
                  const day = Number(emi.start_date.slice(-2))
                  const totalMonths = emi.end_date ? monthIndex(emi.end_date) - monthIndex(emi.start_date) + 1 : 1

                  // SMART PROGRESS LOGIC DECOUPLED
                  const isOwner = currentUserId === emi.owner_id
                  let myProgress = 0, theirProgress = 0, myRole: 'bank' | 'p2p' = 'bank', theirRole = ''
                  
                  if (emi.type === 'personal') {
                    myProgress = emi.owner_months_paid || 0
                  } else if (emi.type === 'lent') {
                    if (isOwner) { myProgress = emi.owner_months_paid || 0; theirProgress = emi.counterparty_months_paid || 0; myRole = 'bank'; theirRole = 'p2p' } 
                    else { myProgress = emi.counterparty_months_paid || 0; theirProgress = emi.owner_months_paid || 0; myRole = 'p2p'; theirRole = 'bank' }
                  } else if (emi.type === 'borrowed') {
                    if (isOwner) { myProgress = emi.owner_months_paid || 0; theirProgress = emi.counterparty_months_paid || 0; myRole = 'p2p'; theirRole = 'bank' } 
                    else { myProgress = emi.counterparty_months_paid || 0; theirProgress = emi.owner_months_paid || 0; myRole = 'bank'; theirRole = 'p2p' }
                  }

                  // THE FIX: Decoupled Completion States
                  const isMyTaskCompleted = myProgress >= totalMonths
                  const isFullyCompleted = emi.type === 'personal' ? isMyTaskCompleted : (myProgress >= totalMonths && theirProgress >= totalMonths)

                  return (
                    <div key={emi.id} className={`p-4 bg-black/40 border border-white/10 rounded-2xl group relative overflow-hidden transition-all hover:bg-white/5 ${isFullyCompleted ? 'opacity-50' : ''}`}>
                      <div className="flex justify-between items-start mb-2">
                        <h3 className="font-bold text-slate-200 text-sm truncate pr-2">{emi.name}</h3>
                        <span className="text-rose-400 font-bold text-sm">₹{<AnimatedNumber value={Number(Number(emi.amount))} format={(_motionAmount) => _motionAmount.toLocaleString('en-IN')} />}</span>
                      </div>
                      
                      <div className="text-xs font-medium text-slate-500 mb-3 bg-white/5 px-2 py-0.5 rounded-md inline-block">
                        Hits on {day}{[1,21,31].includes(day) ? 'st' : [2,22].includes(day) ? 'nd' : [3,23].includes(day) ? 'rd' : 'th'}
                      </div>

                      <div className="space-y-3 mb-3">
                        <div className="w-full">
                          <div className="flex justify-between text-[10px] uppercase font-bold text-slate-400 mb-1.5">
                            <span>{myRole === 'bank' ? 'Bank Payments (You)' : 'P2P Payments (You to Peer)'}</span>
                            <span className="flex items-center text-amber-400"><History className="w-3 h-3 mr-1" /> {myProgress} / {totalMonths} Paid</span>
                          </div>
                          <div className="w-full h-1.5 bg-black/40 rounded-full overflow-hidden">
                            <div className="h-full bg-indigo-400 transition-all duration-500" style={{ width: `${(myProgress / totalMonths) * 100}%` }} />
                          </div>
                        </div>

                        {emi.type !== 'personal' && (
                          <div className="w-full">
                            <div className="flex justify-between text-[10px] uppercase font-bold text-slate-500 mb-1.5">
                              <span>{theirRole === 'bank' ? "Peer's Bank Progress" : "Peer's P2P Progress"}</span>
                              <span className="flex items-center text-amber-400/50"><History className="w-3 h-3 mr-1" /> {theirProgress} / {totalMonths} Paid</span>
                            </div>
                            <div className="w-full h-1.5 bg-black/40 rounded-full overflow-hidden">
                              <div className="h-full bg-slate-600 transition-all duration-500" style={{ width: `${(theirProgress / totalMonths) * 100}%` }} />
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="flex gap-2 pt-3 border-t border-white/10">
                        {/* THE FIX: Button relies only on your personal task progress */}
                        {!isMyTaskCompleted ? (
                          <button onClick={() => void openEmiPayment(emi, myRole, myProgress + 1)} className="flex-1 flex items-center justify-center py-2 bg-white/5 hover:bg-white/10 text-white rounded-lg text-xs font-bold transition-all border border-white/10">
                            {myRole === 'bank' ? <ArrowUpRight className="w-3 h-3 mr-1.5 text-rose-400" /> : <ArrowRightLeft className="w-3 h-3 mr-1.5 text-amber-400" />}
                            {myRole === 'bank' ? 'Pay Bank' : 'Pay Peer'}
                          </button>
                        ) : (
                           <div className="flex-1 text-center py-2 text-xs font-bold text-emerald-500/70 border border-transparent">
                             {myRole === 'bank' ? 'Bank Paid Off' : 'Peer Paid Off'}
                           </div>
                        )}
                        {emi.type === 'personal' && myRole === 'bank' && <button type="button" onClick={() => setHistoryEmi(emi)} className="px-2 py-2 text-[10px] font-semibold text-indigo-300 hover:text-indigo-200">History</button>}
                        <button onClick={() => handleDelete(emi.id)} aria-label={`Delete ${emi.name} recurring payment`} title={`Delete ${emi.name}`} className="p-2 bg-white/5 hover:bg-rose-500/20 hover:text-rose-400 rounded-lg text-slate-500 transition-colors">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )
                })}
                {emis.filter(e => e.status === 'ACTIVE').length === 0 && <p className="text-sm text-slate-500 text-center py-4">No active EMIs.</p>}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ADD EMI MODAL */}
      {isAddModalOpen && <FinancialModal title="New EMI Schedule" eyebrow="Recurring plan" onClose={() => { if (!emiFormDirty || window.confirm('Discard this recurring payment form?')) { resetEmiForm(); setIsAddModalOpen(false) } }} closeLabel="Close recurring plan" busy={isSubmitting} className="financial-modal--recurring" dialogRef={popoverRef} motionKey={emiType}>
            <form onSubmit={handleAddEMI} className="fm-form">
            <div className="fm-body app-recurring-plan-body">
              <LiquidGlassSwitcher activeKey={emiType} label="Recurring plan type" className="app-modal-liquid-switcher w-full">
                {(['personal', 'lent', 'borrowed'] as const).map((t) => (
                  <button key={t} type="button" aria-pressed={emiType === t} onClick={() => setEmiType(t)} {...liquidGlassItemProps(t, emiType === t, 'min-w-0 flex-1 px-1.5 py-2 text-[10px] font-bold capitalize sm:text-xs md:text-sm')}>
                  {t === 'personal' ? 'Personal EMI' : t === 'lent' ? 'Proxy · I pay' : 'Proxy · They pay'}
                  </button>
                ))}
              </LiquidGlassSwitcher>

              <div className="fm-grid"><div className="fm-field fm-wide">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold tracking-wide text-white/50 uppercase">Name / Item</label>
                  <InfoHint key={emiType} label="About this EMI schedule">
                    <p>{emiType === 'personal' ? 'Link your existing loan to track its outstanding. Saving a schedule does not create another debt or payment.' : emiType === 'lent' ? 'You pay the lender; this person repays you. This creates a separate debt between you and them.' : 'This person pays the lender; you repay them. This creates a separate debt between you and them.'}</p>
                    <p>The payment account is a default, not a commitment. You can choose a different account for every installment. Nothing is paid automatically.</p>
                    {emiType === 'personal' ? <p>For an ongoing loan, start with the next unpaid due date. Enter the interest and fees included in each payment when you record it.</p> : <p>If you enter a setup fee, it is recorded against the selected account when the proxy request is accepted.</p>}
                  </InfoHint>
                </div>
                <input type="text" required placeholder="e.g., Phone installment" value={newEmi.name} onChange={(e) => setNewEmi({...newEmi, name: e.target.value})} className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-sm text-white outline-none focus:border-indigo-500/50" disabled={isSubmitting} />
              </div>

              <div data-fm-motion="recurring-field" className="fm-field flex flex-col space-y-1">
                <label className="text-xs font-semibold tracking-wide text-white/50 uppercase">Principal (₹)</label>
                <input type="number" step="0.01" placeholder="60000" value={principal} onChange={(e) => changeEmiField('total', e.target.value)} className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-sm text-white outline-none focus:border-indigo-500/50" disabled={isSubmitting} />
              </div>

              <ModalPresence show={emiType !== 'personal'} className="fm-wide"><div className="fm-grid">
                  <div className="flex flex-col space-y-1 relative">
                    <label htmlFor="emi-person" className="text-xs font-semibold tracking-wide text-white/50 uppercase"><ModalChangeText text={emiType === 'lent' ? 'Who repays you?' : 'Who do you repay?'} /></label>
                    <div className="relative">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-white/40" />
                    <input id="emi-person" aria-label={emiType === 'lent' ? 'Who repays you?' : 'Who do you repay?'} type="text" placeholder="Search people or add a private contact..." value={selectedEntity ? selectedEntity.name : (newShadowName || searchQuery)} onChange={(e) => { setSelectedEntity(null); setNewShadowName(''); setSearchQuery(e.target.value) }} onFocus={() => setIsFocused(true)} onBlur={() => setTimeout(() => setIsFocused(false), 200)} className="w-full bg-black/40 border border-white/10 rounded-xl pl-10 pr-10 py-2.5 text-white outline-none focus:border-indigo-500/50" required disabled={isSubmitting} />
                      {(selectedEntity || newShadowName) && <button type="button" aria-label="Clear selected contact" onClick={() => { setSelectedEntity(null); setNewShadowName(''); setSearchQuery(''); }} className="absolute inset-y-0 right-0 pr-3 flex items-center text-white/40 hover:text-white"><X className="h-4 w-4" /></button>}
                    </div>

                    {isFocused && !searchQuery && !selectedEntity && !newShadowName && myContacts.length > 0 && (
                      <div className="rr-menu-surface fm-search-results absolute top-[105%] left-0 right-0 bg-slate-900 border border-white/10 rounded-xl overflow-hidden shadow-2xl z-50 animate-in fade-in max-h-48 overflow-y-auto">
                        <div className="px-4 py-2 text-xs font-semibold text-slate-500 uppercase tracking-wider bg-black/40 border-b border-white/5">Your Contacts</div>
                        {myContacts.map(contact => (
                          <button key={contact.id} type="button" onClick={() => { setSelectedEntity(contact); setIsFocused(false); }} className="w-full flex items-center px-4 py-3 hover:bg-white/10 transition-colors border-b border-white/5">
                            <div className="bg-emerald-500/20 p-2 rounded-full mr-3"><Users className="w-4 h-4 text-emerald-400" /></div>
                            <div className="text-left flex-1"><p className="text-sm font-medium text-white">{contact.name}</p><p className="text-xs text-emerald-400/70">{contact.subtitle}</p></div>
                          </button>
                        ))}
                      </div>
                    )}
                    {searchQuery.trim() && !selectedEntity && !newShadowName && (
                      <div className="rr-menu-surface fm-search-results absolute top-[105%] left-0 right-0 bg-slate-900 border border-white/10 rounded-xl overflow-hidden shadow-2xl z-50 animate-in fade-in max-h-48 overflow-y-auto">
                        {isSearching && <p role="status" className="px-4 py-2 text-xs">Searching people...</p>}
                        <button type="button" onMouseDown={event => event.preventDefault()} onClick={() => { setNewShadowName(searchQuery.trim()); setSearchQuery(''); setSearchResults([]); setIsSearching(false); setIsFocused(false) }} className="w-full flex items-center gap-3 px-4 py-3 text-left border-b border-white/10">
                          <UserPlus className="h-4 w-4 shrink-0" /><span className="min-w-0 break-words">Add {searchQuery.trim()} as private contact</span>
                        </button>
                        {searchResults.map(entity => (
                          <button key={entity.id} type="button" onClick={() => { setSelectedEntity(entity); setSearchQuery(''); setIsFocused(false); }} className="w-full flex items-center px-4 py-3 hover:bg-white/10 transition-colors border-b border-white/5">
                            <div className={`p-2 rounded-full mr-3 ${entity.type === 'contact' ? 'bg-emerald-500/20' : 'bg-indigo-500/20'}`}>
                              {entity.type === 'contact' ? <Users className="w-4 h-4 text-emerald-400" /> : <User className="w-4 h-4 text-indigo-400" />}
                            </div>
                            <div className="text-left flex-1"><p className="text-sm font-medium text-white">{entity.name}</p><p className={`text-xs ${entity.type === 'contact' ? 'text-emerald-400/70' : 'text-indigo-400/70'}`}>{entity.subtitle}</p></div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-2">
                    <div data-fm-motion="recurring-field" className="flex flex-col space-y-1">
                      <label className="text-xs font-semibold tracking-wide text-white/50 uppercase">Fee (₹)</label>
                      <input type="number" step="0.01" required placeholder="1500" value={processingFee} onChange={(e) => setProcessingFee(e.target.value)} className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-sm text-white outline-none focus:border-indigo-500/50" disabled={isSubmitting} />
                    </div>
                  </div>
                </div></ModalPresence>

              <div data-fm-motion="recurring-field" className="flex flex-col space-y-1">
                <label className="text-xs font-semibold tracking-wide text-indigo-400 uppercase">Monthly EMI (₹)</label>
                <input type="number" step="0.01" placeholder="5000" value={newEmi.amount} onChange={(e) => changeEmiField('monthly', e.target.value)} className="app-emi-amount-input w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-sm text-rose-400 font-bold outline-none focus:border-indigo-500/50" disabled={isSubmitting} />
              </div>

              <div data-fm-motion="recurring-field" className="flex flex-col space-y-1">
                <label htmlFor="emi-months" className="text-xs font-semibold tracking-wide text-white/50 uppercase">Number of months</label>
                <input id="emi-months" type="number" min="1" max="600" step="1" placeholder="12" value={emiMonths} onChange={(e) => changeEmiField('months', e.target.value)} className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-sm text-white outline-none focus:border-indigo-500/50" disabled={isSubmitting} />
              </div>

              <div data-fm-motion="recurring-field" className="flex flex-col space-y-1">
                <label htmlFor="emi-default-account" className="text-xs font-semibold tracking-wide text-white/50 uppercase">Default payment account</label>
                <AppSelect id="emi-default-account" aria-label="Default payment account" value={newEmi.account_id} onChange={(e) => setNewEmi({...newEmi, account_id: e.target.value})} className="w-full bg-black/40 border border-white/10 rounded-xl px-2 py-2 text-sm text-white outline-none focus:border-indigo-500/50 appearance-none" required disabled={isSubmitting}>
                  {accounts.map(acc => <option key={acc.id} value={acc.id} className="text-slate-900">{acc.name}</option>)}
                </AppSelect>
              </div>
              <div className="fm-grid fm-wide relative">
                <div data-fm-motion="recurring-field" className="flex flex-col space-y-1">
                  <label className="text-xs font-semibold tracking-wide text-white/50 uppercase">Start Date</label>
                  <DateInput aria-label="Start Date" value={startDate?format(startDate,'yyyy-MM-dd'):''} onChange={event=>changeEmiField('start', event.target.value)} disabled={isSubmitting}/>

                </div>

                <div data-fm-motion="recurring-field" className="flex flex-col space-y-1">
                  <label className="text-xs font-semibold tracking-wide text-white/50 uppercase">End Date</label>
                  <DateInput aria-label="End Date" min={startDate?format(startDate,'yyyy-MM-dd'):undefined} value={endDate?format(endDate,'yyyy-MM-dd'):''} onChange={event=>changeEmiField('end', event.target.value)} disabled={isSubmitting}/>

                </div>
              </div>

              {emiSummary && <p role={emiPlanView.ok ? 'status' : 'alert'} className={`fm-wide text-xs ${emiPlanView.ok ? 'text-emerald-300' : 'text-amber-300'}`}>{emiSummary}</p>}

              <ModalPresence show={emiType === 'personal'} className="fm-wide">
                  <div className="pt-3 space-y-1">
                    <label className="text-xs font-semibold tracking-wide text-white/50 uppercase">Loan, credit or Pay Later account (optional)</label>
                    <AppSelect aria-label="Linked loan or credit account" value={newEmi.credit_account_id} onChange={e => setNewEmi({...newEmi, credit_account_id: e.target.value})} className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-white outline-none focus:border-indigo-500/50 appearance-none" disabled={isSubmitting}>
                      <option value="">Record EMI as expense</option>
                      {accounts.filter(acc => ['credit', 'credit_card', 'pay_later', 'loan'].includes(acc.type)).map(acc => <option key={acc.id} value={acc.id} className="text-slate-900">{acc.name}</option>)}
                    </AppSelect>

                  </div>
                </ModalPresence>

            </div></div>
              <div className="fm-footer app-recurring-plan-actions">
              <button type="submit" disabled={isSubmitting} className="app-recurring-plan-submit flex h-10 w-full items-center justify-center rounded-xl bg-indigo-500 px-4 text-sm font-bold text-white transition-colors hover:bg-indigo-600 shadow-[0_0_15px_rgba(99,102,241,0.4)] disabled:opacity-50">
                {isSubmitting ? <Loader2 className="w-5 h-5 animate-spin" /> : <ModalChangeText text={emiType === 'personal' ? 'Save Personal EMI' : 'Send EMI Request'}/>}
              </button>
              </div>
            </form>
      </FinancialModal>}

      {/* SMART PAY INSTALLMENT MODAL */}
      {payEmiData && (
        <FinancialModal title={payEmiData.role === 'bank' ? 'Log Bank Payment' : 'Send Payment to Peer'} eyebrow="Installment payment" onClose={() => { if (payFormDirty && !window.confirm('Discard this payment form?')) return; bankPaymentRequestId.current = null; peerPaymentRequestId.current = null; setPayEmiData(null) }} busy={isSubmitting}>
<form onSubmit={handlePayInstallment} className="fm-form"><div className="fm-body"><p className="text-sm text-slate-400 mb-6">Logging monthly payment of <strong className="text-white">₹{(Number(payEmiData.emi.amount)).toLocaleString('en-IN')}</strong> for {payEmiData.emi.name}.{payingLoan ? ' Only the principal portion reduces the loan; enter its interest and fees below.' : payEmiData.emi.credit_account_id ? ' This transfers your payment to the linked credit account and reduces its outstanding balance.' : ''}</p><div className="fm-grid">
              {payEmiData.emi.type === 'personal' && payEmiData.role === 'bank' && (
                <div>
                  <label className="text-xs font-semibold text-slate-400 uppercase">Installment to pay</label>
                  <AppSelect required value={payEmiData.currentMonth} onChange={event => { bankPaymentRequestId.current = crypto.randomUUID(); setPayCharges(''); setPayEmiData({ ...payEmiData, currentMonth: Number(event.target.value) }) }} className="w-full mt-1 bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white outline-none focus:border-indigo-500/50">
                    {bankInstallments.filter(item => item.status !== 'PAID'
                      && (item.status !== 'UNCONFIRMED' || item.due_date >= toIndiaDateInputValue()))
                      .map(item => <option key={item.installment_number} value={item.installment_number}>Month {item.installment_number} · due {formatIndiaDate(item.due_date)}</option>)}
                  </AppSelect>
                </div>
              )}
              <div className="fm-grid fm-wide">
                <div>
                  <label className="text-xs font-semibold text-slate-400 uppercase">Payment Date</label>
                  <DateInput type="date" required max={toIndiaDateInputValue()} value={payDate} onChange={e => { bankPaymentRequestId.current = crypto.randomUUID(); peerPaymentRequestId.current = crypto.randomUUID(); setPayDate(e.target.value) }} className="w-full mt-1 bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white outline-none focus:border-indigo-500/50" />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-400 uppercase">Pay From</label>
                  <div className="relative mt-1">
                    <AppSelect aria-label="Pay From" required value={payAccountId} onChange={e => { bankPaymentRequestId.current = crypto.randomUUID(); peerPaymentRequestId.current = crypto.randomUUID(); setPayAccountId(e.target.value) }} className="w-full bg-black/40 border border-white/10 rounded-xl pl-10 pr-4 py-3 text-white outline-none focus:border-indigo-500/50 appearance-none">
                      <option value="" disabled>Select source...</option>
                      {accounts.map(acc => <option key={acc.id} value={acc.id}>{acc.name}</option>)}
                    </AppSelect>
                  </div>
                </div>
              </div>

              {payingLoan && <div className="fm-field fm-wide"><label htmlFor="loan-installment-charges">Interest and fees included in this EMI</label><input id="loan-installment-charges" type="number" required min="0" max={Number(payEmiData.emi.amount)} step="0.01" value={payCharges} placeholder="Enter charges, or 0" onChange={e=>{bankPaymentRequestId.current=crypto.randomUUID();setPayCharges(e.target.value)}} disabled={isSubmitting}/><p className="account-edit-help">Total bank payment: {formatINR(Number(payEmiData.emi.amount))}. {payCharges.trim()!=='' && Number(payCharges)>=0 && Number(payCharges)<=Number(payEmiData.emi.amount)?`Principal reduction: ${formatINR(Number(payEmiData.emi.amount)-Number(payCharges))}.`:'Enter the lender’s interest and fee amount to calculate the principal reduction.'} Charges are counted as expenses; only principal reduces the loan.</p></div>}
              <div className="p-4 mt-2 bg-indigo-500/10 border border-indigo-500/20 rounded-xl">
                <div className="flex justify-between items-end mb-2">
                  <p className="text-sm text-indigo-200">You are paying for:</p>
                  <p className="text-xl font-black text-indigo-400">Month {payEmiData.currentMonth}</p>
                </div>
              </div>

              </div></div><div className="fm-footer">
                <button type="button" onClick={() => { if (payFormDirty) { if (!window.confirm('Discard this payment form?')) return } bankPaymentRequestId.current = null; peerPaymentRequestId.current = null; setPayEmiData(null) }} className="flex-1 py-3 bg-white/5 hover:bg-white/10 text-white rounded-xl font-bold transition-colors">Cancel</button>
                <button type="submit" disabled={isSubmitting} className="flex-1 flex justify-center py-3 bg-indigo-500 hover:bg-indigo-600 text-white rounded-xl font-bold transition-all shadow-[0_0_15px_rgba(99,102,241,0.3)] disabled:opacity-50">
                  {isSubmitting ? <Loader2 className="w-5 h-5 animate-spin" /> : 'Log Payment'}
                </button>
              </div>
            </form>
        </FinancialModal>
      )}
      <InstallmentHistoryModal
        isOpen={Boolean(historyEmi)}
        scheduleKind="BANK_EMI"
        scheduleId={historyEmi?.id || ''}
        title={historyEmi?.name || 'EMI'}
        onClose={() => setHistoryEmi(null)}
        onChanged={fetchEngineData}
      />
    </div>
  )
}
