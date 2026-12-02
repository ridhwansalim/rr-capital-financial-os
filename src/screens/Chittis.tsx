import AppSelect from '../components/ui/AppSelect'
import DateInput from '../components/ui/DateInput'
import FinancialModal from '../components/ui/FinancialModal'
import AnimatedNumber from '../components/motion/AnimatedNumber'
import React, { useState, useEffect, useRef, useCallback } from 'react'
import { Landmark, Plus, IndianRupee, Calendar, Trophy, ArrowUpRight, ArrowDownRight, Wallet, Loader2, CheckCircle2, History, Pencil, Trash2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { safeBackendErrorMessage } from '../lib/safeErrorMessages'
import { useModalBack } from '../lib/useModalBack'
import { formatIndiaDate, indiaDateInputToIso, toIndiaDateInputValue } from '../lib/financeDate'
import InstallmentHistoryModal from '../components/InstallmentHistoryModal'
import PageHeader from '../components/PageHeader'
import { usePageSnapshot } from '../lib/pageData'

interface Account {
  id: string
  name: string
  type: string
}

interface Chitti {
  id: string
  name: string
  total_pot: number
  duration_months: number
  monthly_installment: number
  start_date: string
  status: string
  received_month_number: number | null
  fee_deducted: number
  payout_received: number
  months_paid: number
}

export default function Chittis() {

  // Modals
  const [isNewModalOpen, setIsNewModalOpen] = useState(false)
  const [editingChitti, setEditingChitti] = useState<Chitti | null>(null)
  const [claimModalData, setClaimModalData] = useState<Chitti | null>(null)
  const [payModalData, setPayModalData] = useState<Chitti | null>(null)
  const [historyModalData, setHistoryModalData] = useState<Chitti | null>(null)
  const claimRequestId = useRef<string | null>(null)
  const payRequestId = useRef<string | null>(null)

  // New/Edit Chitti Form
  const [newName, setNewName] = useState('')
  const [newPot, setNewPot] = useState('')
  const [newDuration, setNewDuration] = useState('')
  const [newStartDate, setNewStartDate] = useState(() => toIndiaDateInputValue())
  const [isSubmitting, setIsSubmitting] = useState(false)

  // Claim Pot Form
  const [claimMonth, setClaimMonth] = useState('')
  const [claimFee, setClaimFee] = useState('')
  const [claimAccountId, setClaimAccountId] = useState('')

  // Pay Installment Form
  const [payAccountId, setPayAccountId] = useState('')
  const [payDate, setPayDate] = useState(() => toIndiaDateInputValue())
  const [payMonth, setPayMonth] = useState('')
  const [payChoices, setPayChoices] = useState<Array<{ installment_number: number; due_date: string; status: string }>>([])


  useEffect(() => {
    if (editingChitti) {
      setNewName(editingChitti.name)
      setNewPot(editingChitti.total_pot.toString())
      setNewDuration(editingChitti.duration_months.toString())
      setNewStartDate(editingChitti.start_date.split('T')[0])
    }
  }, [editingChitti])

  const loadData = useCallback(async () => {
    const [chittiRes,accRes]=await Promise.all([
      supabase.from('chittis').select('*').order('created_at',{ascending:false}),
      supabase.from('accounts').select('id,name,type'),
    ])
    if(chittiRes.error || accRes.error) throw chittiRes.error || accRes.error
    return {chittis:(chittiRes.data || []) as Chitti[],accounts:(accRes.data || []) as Account[]}
  },[])
  const {data,isLoading,refresh:fetchData}=usePageSnapshot('chittis',loadData)
  const chittis=data?.chittis || [],accounts=data?.accounts || []

  const handleCloseModal = (discard = false) => {
    const dirty = editingChitti
      ? newName !== editingChitti.name || newPot !== String(editingChitti.total_pot) || newDuration !== String(editingChitti.duration_months) || newStartDate !== editingChitti.start_date.split('T')[0]
      : Boolean(newName || newPot || newDuration)
    if (!discard && dirty && !window.confirm('Discard this Chitti plan and close the form?')) return
    setIsNewModalOpen(false)
    setEditingChitti(null)
    setNewName('')
    setNewPot('')
    setNewDuration('')
    setNewStartDate(toIndiaDateInputValue())
  }

  const chittiFormDirty = editingChitti
    ? newName !== editingChitti.name || newPot !== String(editingChitti.total_pot) || newDuration !== String(editingChitti.duration_months) || newStartDate !== editingChitti.start_date.split('T')[0]
    : Boolean(newName || newPot || newDuration)
  useModalBack(isNewModalOpen || !!editingChitti, () => handleCloseModal(true), chittiFormDirty, 'Discard this Chitti plan and close the form?')
  useModalBack(!!claimModalData, () => setClaimModalData(null), Boolean(claimMonth || claimFee || claimAccountId), 'Discard this Chitti claim?')
  useModalBack(!!payModalData, () => setPayModalData(null), payDate !== toIndiaDateInputValue(), 'Discard this installment form?')

  // --- ACTIONS ---

  const handleCreateChitti = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsSubmitting(true)
    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) throw new Error("Not authenticated")

      const totalPot = parseFloat(newPot)
      const duration = parseInt(newDuration)
      const monthly = totalPot / duration

      if (editingChitti) {
        const { error } = await supabase.from('chittis')
          .update({
            name: newName,
            total_pot: totalPot,
            duration_months: duration,
            monthly_installment: monthly,
            start_date: newStartDate,
          })
          .eq('id', editingChitti.id)
        if (error) throw error
      } else {
        const { error } = await supabase.from('chittis').insert([{
          owner_id: user.id,
          name: newName,
          total_pot: totalPot,
          duration_months: duration,
          monthly_installment: monthly,
          start_date: newStartDate,
          months_paid: 0,
          status: 'ACTIVE'
        }])
        if (error) throw error
      }

      window.dispatchEvent(new Event('rr:financial-data-changed'))
      handleCloseModal(true)
      fetchData()
    } catch {
      alert("Failed to save Chitti plan.")
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleClaimPot = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!claimModalData || !claimAccountId) return
    setIsSubmitting(true)

    try {
      const fee = parseFloat(claimFee || '0')
      claimRequestId.current ||= crypto.randomUUID()
      const { error } = await supabase.rpc('claim_chitti_pot', {
        p_request_id: claimRequestId.current,
        p_chitti_id: claimModalData.id,
        p_account_id: claimAccountId,
        p_month_number: Number(claimMonth),
        p_fee_amount: fee
      })
      if (error) throw error

      claimRequestId.current = null
      window.dispatchEvent(new Event('rr:financial-data-changed'))
      setClaimModalData(null)
      setClaimMonth('')
      setClaimFee('')
      setClaimAccountId('')
      fetchData()
    } catch {
      alert("Failed to claim pot.")
    } finally {
      setIsSubmitting(false)
    }
  }

  const handlePayInstallment = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!payModalData || !payAccountId) return
    setIsSubmitting(true)

    try {
      // Ensure timezone safety by forcing midday
      const secureDate = indiaDateInputToIso(payDate)
      const currentMonthPaying = Number(payMonth)
      if (!Number.isInteger(currentMonthPaying) || currentMonthPaying < 1) throw new Error('Choose an unpaid installment.')
      payRequestId.current ||= crypto.randomUUID()
      const { error } = await supabase.rpc('pay_chitti_installment', {
        p_request_id: payRequestId.current,
        p_chitti_id: payModalData.id,
        p_account_id: payAccountId,
        p_expected_month: currentMonthPaying,
        p_created_at: secureDate
      })
      if (error) throw error

      payRequestId.current = null
      window.dispatchEvent(new Event('rr:financial-data-changed'))
      setPayModalData(null)
      setPayAccountId('')
      setPayDate(toIndiaDateInputValue())
      fetchData()
    } catch {
      console.error('Chitti installment payment failed')
      alert("Failed to log installment. Please ensure an account is selected.")
    } finally {
      setIsSubmitting(false)
    }
  }

  const openPayInstallment = async (chitti: Chitti) => {
    setPayChoices([])
    setPayMonth('')
    setPayModalData(chitti)
    payRequestId.current = crypto.randomUUID()
    const { data, error } = await supabase.rpc('list_installment_occurrences', {
      p_schedule_kind: 'CHITTI', p_schedule_id: chitti.id
    })
    if (error) {
      alert(safeBackendErrorMessage(error, 'Could not load this payment schedule. Refresh and try again.'))
      setPayModalData(null)
      return
    }
    const choices = (data || []) as Array<{ installment_number: number; due_date: string; status: string }>
    setPayChoices(choices)
    const firstUnpaid = choices.find(item => item.status !== 'PAID'
      && (item.status !== 'UNCONFIRMED' || item.due_date >= toIndiaDateInputValue()))
    setPayMonth(firstUnpaid ? String(firstUnpaid.installment_number) : '')
  }

  const handleDeleteChitti = async (id: string) => {
    if (!confirm("Are you sure you want to delete this Chitti plan? This will NOT delete associated transactions.")) return

    try {
      const { error } = await supabase.from('chittis').delete().eq('id', id)
      if (error) throw error
      window.dispatchEvent(new Event('rr:financial-data-changed'))
      fetchData()
    } catch {
      alert("Failed to delete Chitti plan.")
    }
  }

  // --- DERIVED METRICS ---
  const activeChittis = chittis.filter(c => c.status === 'ACTIVE' && (c.months_paid || 0) < c.duration_months)
  const totalCommitment = activeChittis.reduce((sum, c) => sum + Number(c.monthly_installment), 0)
  const totalPotValue = activeChittis.reduce((sum, c) => sum + Number(c.total_pot), 0)

  if (isLoading) {
    return (
      <div className="p-4 sm:p-6 w-full max-w-7xl mx-auto pb-32 animate-pulse" aria-label="Loading Chittis">
        <div className="mb-8 flex items-end justify-between gap-4"><div className="space-y-3"><div className="h-8 w-48 rounded-lg bg-white/10"/><div className="h-4 w-72 max-w-full rounded bg-white/5"/></div><div className="h-11 w-36 rounded-xl bg-white/10"/></div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">{[0,1,2].map(i => <div key={i} className="h-28 rounded-3xl border border-white/10 bg-white/5"/>)}</div>
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">{[0,1,2,3].map(i => <div key={i} className="h-64 rounded-3xl border border-white/10 bg-white/5 p-6"><div className="h-5 w-40 rounded bg-white/10"/><div className="mt-5 h-3 w-3/4 rounded bg-white/5"/><div className="mt-3 h-3 w-1/2 rounded bg-white/5"/></div>)}</div>
      </div>
    )
  }

  return (
    <div className="page-shell w-full max-w-7xl mx-auto animate-in fade-in duration-300 pb-32">
      
      <PageHeader actionInToolbar title="Chitti / ROSCA" description="Manage rotating savings and credit associations." icon={<Landmark className="text-accent-400" />} action={<button
          onClick={() => setIsNewModalOpen(true)}
          className="flex w-full items-center justify-center rounded-xl bg-accent-500 px-6 py-3 font-bold text-white transition-all hover:bg-accent-600 md:w-auto"
        >
          <Plus className="w-5 h-5 mr-2" /> New Plan
        </button>} />

      {/* Metrics Row */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-8">
        <div className="surface-panel rounded-3xl p-6">
          <p className="text-sm font-semibold text-slate-400 uppercase tracking-wider mb-2">Total Active Pots</p>
          <div className="text-3xl font-black text-white flex items-center">
            <IndianRupee className="w-6 h-6 mr-1 text-accent-400" />
            {<AnimatedNumber value={Number(totalPotValue)} format={(_motionAmount) => _motionAmount.toLocaleString('en-IN')} />}
          </div>
        </div>
        <div className="surface-panel rounded-3xl p-6">
          <p className="text-sm font-semibold text-slate-400 uppercase tracking-wider mb-2">Monthly Commitment</p>
          <div className="text-3xl font-black text-white flex items-center">
            <IndianRupee className="w-6 h-6 mr-1 text-rose-400" />
            {<AnimatedNumber value={Number(totalCommitment)} format={(_motionAmount) => _motionAmount.toLocaleString('en-IN', { maximumFractionDigits: 0 })} />}
          </div>
        </div>
      </div>

      {/* Chitti Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-6">
        {chittis.map(chitti => {
          const monthsPaid = chitti.months_paid || 0
          const isCompleted = monthsPaid >= chitti.duration_months

          return (
            <div key={chitti.id} className={`surface-panel rounded-3xl p-6 relative overflow-hidden group ${isCompleted ? 'opacity-70' : ''}`}>
              
              {/* Top Actions & Status */}
              <div className="absolute top-6 right-6 flex items-center gap-2">
                <button 
                  onClick={() => setEditingChitti(chitti)}
                  aria-label={`Edit ${chitti.name}`}
                  title="Edit plan"
                  className="p-2 bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white rounded-lg transition-all border border-white/5"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
                <button 
                  onClick={() => handleDeleteChitti(chitti.id)}
                  aria-label={`Delete ${chitti.name}`}
                  title="Delete plan"
                  className="p-2 bg-white/5 hover:bg-rose-500/10 text-slate-400 hover:text-rose-400 rounded-lg transition-all border border-white/5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>

                {chitti.received_month_number ? (
                  <span className="flex items-center text-xs font-bold px-2 py-1 bg-emerald-500/20 text-emerald-400 rounded-lg border border-emerald-500/30">
                    <CheckCircle2 className="w-3 h-3 mr-1" /> Claimed
                  </span>
                ) : (
                  <span className="flex items-center text-xs font-bold px-2 py-1 bg-indigo-500/20 text-indigo-400 rounded-lg border border-indigo-500/30">
                    Active
                  </span>
                )}
              </div>

              <h3 className="text-xl font-bold mb-4 pr-32">{chitti.name}</h3>
              
              <div className="grid grid-cols-2 gap-4 mb-6">
                <div>
                  <p className="text-xs text-slate-400 mb-1">Total Pot</p>
                  <p className="font-bold flex items-center text-lg">
                    <IndianRupee className="w-4 h-4 text-emerald-400" />
                    {<AnimatedNumber value={Number(Number(chitti.total_pot))} format={(_motionAmount) => _motionAmount.toLocaleString('en-IN')} />}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-400 mb-1">Monthly</p>
                  <p className="font-bold flex items-center text-lg">
                    <IndianRupee className="w-4 h-4 text-rose-400" />
                    {<AnimatedNumber value={Number(Number(chitti.monthly_installment))} format={(_motionAmount) => _motionAmount.toLocaleString('en-IN', { maximumFractionDigits: 0 })} />}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-400 mb-1">Progress</p>
                  <p className="font-bold flex items-center text-sm text-amber-400">
                    <History className="w-4 h-4 mr-1" />
                    {monthsPaid} / {chitti.duration_months} Paid
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-400 mb-1">Start Date</p>
                  <p className="font-bold flex items-center text-sm">
                    {formatIndiaDate(chitti.start_date, { month: 'short', year: 'numeric' })}
                  </p>
                </div>
              </div>

              {/* Progress Bar Visual */}
              <div className="w-full h-1.5 bg-black/40 rounded-full mb-4 overflow-hidden">
                <div 
                  className="h-full bg-amber-400 transition-all duration-500"
                  style={{ width: `${(monthsPaid / chitti.duration_months) * 100}%` }}
                />
              </div>
              <button type="button" onClick={() => setHistoryModalData(chitti)} className="mb-3 text-xs font-semibold text-indigo-300 hover:text-indigo-200 underline underline-offset-4">Review installment history</button>

              {/* Actions */}
              <div className="flex gap-3 pt-4 border-t border-white/10">
                {!isCompleted ? (
                  <button 
                    onClick={() => void openPayInstallment(chitti)}
                    className="flex-1 flex items-center justify-center py-2.5 bg-white/5 hover:bg-white/10 text-white rounded-xl text-sm font-bold transition-all border border-white/10"
                  >
                    <ArrowUpRight className="w-4 h-4 mr-1.5 text-rose-400" /> Pay
                  </button>
                ) : (
                  <div className="flex-1 text-center py-2.5 text-sm font-bold text-slate-500 border border-transparent">
                    All Installments Paid
                  </div>
                )}
                
                {!chitti.received_month_number && (
                  <button 
                    onClick={() => { claimRequestId.current = crypto.randomUUID(); setClaimModalData(chitti) }}
                    className="flex-1 flex items-center justify-center py-2.5 bg-accent-500/20 hover:bg-accent-500/30 text-accent-300 rounded-xl text-sm font-bold transition-all border border-accent-500/30"
                  >
                    <Trophy className="w-4 h-4 mr-1.5" /> Claim Pot
                  </button>
                )}
              </div>

              {/* Claimed Details (if claimed) */}
              {chitti.received_month_number && (
                <div className="mt-4 p-3 bg-black/40 rounded-xl border border-white/5">
                  <p className="text-xs text-slate-400 mb-1 text-center">Payout Received in Month {chitti.received_month_number}</p>
                  <div className="flex justify-between items-center px-2">
                    <span className="text-sm font-bold text-emerald-400">+₹{<AnimatedNumber value={Number(Number(chitti.payout_received))} format={(_motionAmount) => _motionAmount.toLocaleString('en-IN')} />}</span>
                    <span className="text-xs text-rose-400">Fee: ₹{<AnimatedNumber value={Number(Number(chitti.fee_deducted))} format={(_motionAmount) => _motionAmount.toLocaleString('en-IN')} />}</span>
                  </div>
                </div>
              )}
            </div>
          )
        })}
        {chittis.length === 0 && (
          <div className="col-span-full py-20 text-center border-2 border-dashed border-white/10 rounded-3xl">
            <Landmark className="w-12 h-12 text-slate-600 mx-auto mb-4" />
            <h3 className="text-xl font-bold text-slate-400 mb-2">No Active Plans</h3>
            <p className="text-slate-500">Create your first Chitti to start tracking.</p>
          </div>
        )}
      </div>

      {/* --- MODALS --- */}
      
      {/* 1. New/Edit Chitti Modal */}
      {(isNewModalOpen || editingChitti) && (
        <FinancialModal title={editingChitti ? 'Edit Chitti Plan' : 'Create New Chitti'} eyebrow="Chitti plan" onClose={() => handleCloseModal()} busy={isSubmitting} className="financial-modal--chitti">
<form onSubmit={handleCreateChitti} className="fm-form"><div className="fm-body"><div className="fm-grid">
              <div>
                <label className="text-xs font-semibold text-slate-400 uppercase">Plan Name / Organizer</label>
                <input type="text" required value={newName} onChange={e => setNewName(e.target.value)} placeholder="e.g., KSFE Golden Plan" className="w-full mt-1 bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white outline-none focus:border-accent-500/50" />
              </div>
              <div className="fm-grid fm-wide">
                <div>
                  <label className="text-xs font-semibold text-slate-400 uppercase">Total Pot (₹)</label>
                  <input type="number" required min="1" value={newPot} onChange={e => setNewPot(e.target.value)} placeholder="100000" className="w-full mt-1 bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white outline-none focus:border-accent-500/50" />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-400 uppercase">Duration (Months)</label>
                  <input type="number" required min="1" value={newDuration} onChange={e => setNewDuration(e.target.value)} placeholder="10" className="w-full mt-1 bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white outline-none focus:border-accent-500/50" />
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-400 uppercase">Start Date</label>
                <DateInput type="date" required value={newStartDate} onChange={e => setNewStartDate(e.target.value)} className="w-full mt-1 bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white outline-none focus:border-accent-500/50" />
              </div>

              {/* Live Preview */}
              {newPot && newDuration && (
                <div className="fm-wide p-3 bg-indigo-500/10 border border-indigo-500/20 rounded-xl text-center">
                  <p className="text-xs text-indigo-300 uppercase font-bold mb-1">Monthly Installment</p>
                  <p className="text-xl font-black text-white">₹{((Number(newPot) / Number(newDuration))).toLocaleString('en-IN', { maximumFractionDigits: 0 })} / month</p>
                </div>
              )}

              </div></div><div className="fm-footer">
              <button type="button" onClick={() => handleCloseModal()} className="flex-1 py-3 bg-white/5 hover:bg-white/10 text-white rounded-xl font-bold transition-colors">Cancel</button>
                <button type="submit" disabled={isSubmitting} className="flex-1 flex justify-center py-3 bg-accent-500 hover:bg-accent-600 text-white rounded-xl font-bold transition-all shadow-[0_0_15px_rgba(var(--accent-500),0.3)] disabled:opacity-50">
                  {isSubmitting ? <Loader2 className="w-5 h-5 animate-spin" /> : editingChitti ? 'Update Plan' : 'Create Plan'}
                </button>
              </div>
            </form>
        </FinancialModal>
      )}

      {/* 2. Claim Pot Modal */}
      {claimModalData && (
        <FinancialModal title="Claim Pot" eyebrow="Chitti payout" onClose={() => { if ((claimMonth || claimFee || claimAccountId) && !window.confirm('Discard this Chitti claim?')) return; claimRequestId.current = null; setClaimModalData(null) }} busy={isSubmitting} className="financial-modal--chitti">
<form onSubmit={handleClaimPot} className="fm-form"><div className="fm-body"><div className="fm-grid"><div className="fm-wide"><p className="text-sm text-slate-400 mb-6">You are auctioning/claiming the <strong className="text-white">₹{(Number(claimModalData.total_pot)).toLocaleString('en-IN')}</strong> pot for {claimModalData.name}.</p></div>
              <div className="fm-grid fm-wide">
                <div>
                  <label className="text-xs font-semibold text-slate-400 uppercase">Win Month #</label>
                  <input type="number" required min="1" max={claimModalData.duration_months} value={claimMonth} onChange={e => setClaimMonth(e.target.value)} placeholder="e.g., 4" className="w-full mt-1 bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white outline-none focus:border-emerald-500/50" />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-400 uppercase">Auction Fee (₹)</label>
                  <input type="number" required min="0" value={claimFee} onChange={e => setClaimFee(e.target.value)} placeholder="2000" className="w-full mt-1 bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white outline-none focus:border-emerald-500/50" />
                </div>
              </div>
              
              <div>
                <label className="text-xs font-semibold text-slate-400 uppercase">Deposit To Account</label>
                <div className="relative mt-1">
                  <Wallet className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                  <AppSelect required value={claimAccountId} onChange={e => setClaimAccountId(e.target.value)} className="w-full bg-black/40 border border-white/10 rounded-xl pl-10 pr-4 py-3 text-white outline-none focus:border-emerald-500/50 appearance-none">
                    <option value="" disabled>Select receiving account...</option>
                    {accounts.map(acc => <option key={acc.id} value={acc.id}>{acc.name}</option>)}
                  </AppSelect>
                </div>
              </div>

              {/* Calculation Preview */}
              {claimFee && (
                <div className="fm-wide p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-xl text-center flex justify-between items-center">
                  <span className="text-sm font-medium text-emerald-300">Final Payout Received:</span>
                  <span className="text-xl font-black text-emerald-400">₹{((claimModalData.total_pot - Number(claimFee))).toLocaleString('en-IN')}</span>
                </div>
              )}

              </div></div><div className="fm-footer">
                <button type="button" onClick={() => { if ((claimMonth || claimFee || claimAccountId) && !window.confirm('Discard this Chitti claim?')) return; claimRequestId.current = null; setClaimModalData(null) }} className="flex-1 py-3 bg-white/5 hover:bg-white/10 text-white rounded-xl font-bold transition-colors">Cancel</button>
                <button type="submit" disabled={isSubmitting} className="flex-1 flex justify-center py-3 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl font-bold transition-all shadow-[0_0_15px_rgba(16,185,129,0.3)] disabled:opacity-50">
                  {isSubmitting ? <Loader2 className="w-5 h-5 animate-spin" /> : 'Log Payout'}
                </button>
              </div>
            </form>
        </FinancialModal>
      )}

      {/* 3. Pay Installment Modal */}
      {payModalData && (
        <FinancialModal title="Pay Installment" eyebrow="Chitti payment" onClose={() => { if (payDate !== toIndiaDateInputValue() && !window.confirm('Discard this installment form?')) return; payRequestId.current = null; setPayModalData(null) }} busy={isSubmitting} className="financial-modal--chitti">
<form onSubmit={handlePayInstallment} className="fm-form"><div className="fm-body"><div className="fm-grid"><div className="fm-wide"><p className="text-sm text-slate-400 mb-6">Logging monthly payment of <strong className="text-white">₹{(Number(payModalData.monthly_installment)).toLocaleString('en-IN')}</strong> for {payModalData.name}.</p></div>
              <div>
                <label className="text-xs font-semibold text-slate-400 uppercase">Installment to pay</label>
                <AppSelect required value={payMonth} onChange={event => { if (event.target.value !== payMonth) payRequestId.current = crypto.randomUUID(); setPayMonth(event.target.value) }} className="w-full mt-1 bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white outline-none focus:border-rose-500/50">
                  <option value="" disabled>Select installment...</option>
                  {payChoices.filter(item => item.status !== 'PAID'
                    && (item.status !== 'UNCONFIRMED' || item.due_date >= toIndiaDateInputValue()))
                    .map(item => <option key={item.installment_number} value={item.installment_number}>Month {item.installment_number} · due {formatIndiaDate(item.due_date)}</option>)}
                </AppSelect>
              </div>
              
              <div className="fm-grid fm-wide">
                <div>
                  <label className="text-xs font-semibold text-slate-400 uppercase">Payment Date</label>
                  <DateInput 
                    type="date" required max={toIndiaDateInputValue()}
                    value={payDate} 
                    onChange={e => { if (e.target.value !== payDate) payRequestId.current = crypto.randomUUID(); setPayDate(e.target.value) }}
                    className="w-full mt-1 bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white outline-none focus:border-rose-500/50" 
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-400 uppercase">Pay From Account</label>
                  <div className="relative mt-1">
                    <Wallet className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                    <AppSelect required value={payAccountId} onChange={e => { if (e.target.value !== payAccountId) payRequestId.current = crypto.randomUUID(); setPayAccountId(e.target.value) }} className="w-full bg-black/40 border border-white/10 rounded-xl pl-10 pr-4 py-3 text-white outline-none focus:border-rose-500/50 appearance-none">
                      <option value="" disabled>Select source...</option>
                      {accounts.map(acc => <option key={acc.id} value={acc.id}>{acc.name}</option>)}
                    </AppSelect>
                  </div>
                </div>
              </div>

              {/* Progress Summary Box */}
              <div className="fm-wide p-4 mt-2 bg-amber-500/10 border border-amber-500/20 rounded-xl">
                <div className="flex justify-between items-end mb-2">
                  <p className="text-sm text-amber-200">You are paying for:</p>
                  <p className="text-xl font-black text-amber-400">Month {payMonth || '—'}</p>
                </div>
                <div className="border-t border-amber-500/20 pt-2 flex justify-between items-center text-xs">
                  <span className="text-slate-400">Remaining after this payment:</span>
                  <span className="font-bold text-white">
                    {Math.max(0, payChoices.filter(item => item.status !== 'PAID').length - (payMonth ? 1 : 0))} installments after this
                  </span>
                </div>
              </div>

              </div></div><div className="fm-footer">
                <button type="button" onClick={() => { if (payDate !== toIndiaDateInputValue() && !window.confirm('Discard this installment form?')) return; payRequestId.current = null; setPayModalData(null) }} className="flex-1 py-3 bg-white/5 hover:bg-white/10 text-white rounded-xl font-bold transition-colors">Cancel</button>
                <button type="submit" disabled={isSubmitting} className="flex-1 flex justify-center py-3 bg-rose-500 hover:bg-rose-600 text-white rounded-xl font-bold transition-all shadow-[0_0_15px_rgba(244,63,94,0.3)] disabled:opacity-50">
                  {isSubmitting ? <Loader2 className="w-5 h-5 animate-spin" /> : 'Log Payment'}
                </button>
              </div>
            </form>
        </FinancialModal>
      )}

      <InstallmentHistoryModal
        isOpen={Boolean(historyModalData)}
        scheduleKind="CHITTI"
        scheduleId={historyModalData?.id || ''}
        title={historyModalData?.name || 'Chitti'}
        onClose={() => setHistoryModalData(null)}
        onChanged={fetchData}
      />

    </div>
  )
}
