import './debts.css'
import {canSettleDebt,owedToViewer} from '../lib/personDebts'
import AppSelect from '../components/ui/AppSelect'
import AnimatedNumber from '../components/motion/AnimatedNumber'
import { useCallback, useEffect, useState } from 'react'
import { formatIndianNumber } from '../lib/formatCurrency'
import { Link } from 'react-router-dom'
import PageHeader from '../components/PageHeader'
import { Users, ArrowUpRight, ChevronDown, ChevronUp, Loader2, MoreHorizontal, Plus, Wallet } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { usePageOwnerId, usePageSnapshot } from '../lib/pageData'
import { formatIndiaDate } from '../lib/financeDate'
import SplitExpenseModal from '../components/SplitExpenseModal'
import SettleDebtModal from '../components/SettleDebtModal'
import SplitChangeRequests from '../components/SplitChangeRequests'
import RecordRepaymentsModal, { type RepaymentItem } from '../components/RecordRepaymentsModal'

const NO_ITEMS: RepaymentItem[] = []

interface DebtEntry {
  id: string
  amount: number
  description: string
  created_at: string
  type: 'lent' | 'borrowed'
  isPayable: boolean
  isSplitShare: boolean
  totalBillAmount?: number
  splitGroupId?: string | null
  obligation: Record<string, any>
}
interface AggregatedDebt {
  key: string
  counterpartyName: string
  netBalance: number
  transactions: DebtEntry[]
}
interface SplitGroup { id: string; name: string }

export default function Debts() {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [splitOpen, setSplitOpen] = useState(false)
  const [settling, setSettling] = useState<Record<string, any> | null>(null)
  const [personMenu, setPersonMenu] = useState<string | null>(null)
  const [repaying, setRepaying] = useState<{ title: string; items: RepaymentItem[] } | null>(null)
  const currentUserId=usePageOwnerId() || ''
  const [groupFilter, setGroupFilter] = useState('all')
  const [search,setSearch]=useState('')
  const [balanceFilter,setBalanceFilter]=useState('all')

  const loadDebts=useCallback(async()=>{
      const user={id:currentUserId}
      const debtQuery=()=>supabase.from('obligations').select('id, owner_id, creditor_profile_id, debtor_profile_id, contact_id, shadow_contact_id, amount, reason, description, created_at, status, type, is_split_share, total_bill_amount, split_group_id, receiver_account_id, initiator_account_id, related_transaction_id')
          .or(`owner_id.eq.${user.id},creditor_profile_id.eq.${user.id},debtor_profile_id.eq.${user.id}`).in('status', ['ACCEPTED', 'PENDING','ACTIVE']).order('created_at', { ascending: false }).order('id')
      const [{ data: obligations, error }, { data: savedGroups, error: groupsError }] = await Promise.all([
        debtQuery().range(0,499),
        supabase.from('split_groups').select('id,name').order('name'),
      ])
      if (error) throw error
      if (groupsError) throw groupsError
      const rows = obligations || []
      if(rows.length===500){for(let page=500;;page+=500){const next=await debtQuery().range(page,page+499);if(next.error)throw next.error;rows.push(...(next.data||[]));if(!next.data||next.data.length<500)break}}
      const profileIds = new Set<string>()
      const contactIds = new Set<string>()
      for (const row of rows) {
        if (row.creditor_profile_id && row.creditor_profile_id !== user.id) profileIds.add(row.creditor_profile_id)
        if (row.debtor_profile_id && row.debtor_profile_id !== user.id) profileIds.add(row.debtor_profile_id)
        if (row.shadow_contact_id || row.contact_id) contactIds.add(row.shadow_contact_id || row.contact_id)
      }
      const [profileResult, contactResult] = await Promise.all([
        profileIds.size ? supabase.rpc('profile_labels', { p_profile_ids: [...profileIds] }) : Promise.resolve({ data: [], error: null }),
        contactIds.size ? supabase.from('contacts').select('id,name').in('id', [...contactIds]) : Promise.resolve({ data: [], error: null }),
      ])
      if(profileResult.error || contactResult.error) throw profileResult.error || contactResult.error
      const nameMap: Record<string, string> = {}
      profileResult.data?.forEach((profile: { id: string; full_name: string | null; username: string | null }) => { nameMap[profile.id] = profile.full_name || profile.username || 'Unknown user' })
      contactResult.data?.forEach(contact => { nameMap[contact.id] = contact.name || 'Unknown contact' })

      const grouped = new Map<string, AggregatedDebt>()
      rows.forEach(row => {
        const isLender = owedToViewer(row,user.id)
        const counterpartyId = isLender ? row.debtor_profile_id : row.creditor_profile_id
        const contactId=row.shadow_contact_id || row.contact_id
        const key = contactId ? `contact:${contactId}` : `profile:${counterpartyId || row.owner_id}`
        const name = contactId ? nameMap[contactId] : nameMap[counterpartyId || '']
        const amount = Number(row.amount) || 0
        const entry: DebtEntry = {
          id: row.id,
          amount,
          description: row.reason || row.description || (row.is_split_share ? 'Split bill share' : 'Debt'),
          created_at: row.created_at,
          type: isLender ? 'lent' : 'borrowed',
          isPayable: canSettleDebt(row,user.id),
          isSplitShare: Boolean(row.is_split_share),
          totalBillAmount: row.total_bill_amount == null ? undefined : Number(row.total_bill_amount),
          splitGroupId: row.split_group_id,
          obligation: { ...row, amount, description: row.description || row.reason },
        }
        const group = grouped.get(key) || { key, counterpartyName: name || 'Unknown', netBalance: 0, transactions: [] }
        group.netBalance += isLender ? amount : -amount
        group.transactions.push(entry)
        grouped.set(key, group)
      })
      return {debts:[...grouped.values()].sort((a,b)=>Math.abs(b.netBalance)-Math.abs(a.netBalance)),groups:(savedGroups || []) as SplitGroup[]}
  },[currentUserId])
  const {data,isLoading,refresh:fetchDebts}=usePageSnapshot('debts',loadDebts)
  const debts=data?.debts || [],groups=data?.groups || []
  const toggleExpand = (key: string) => setExpanded(previous => ({ ...previous, [key]: !previous[key] }))
  const shownDebts = groupFilter === 'all'
    ? debts
    : debts.map(debt => ({ ...debt, transactions: debt.transactions.filter(entry => entry.splitGroupId === groupFilter) }))
      .map(debt => ({ ...debt, netBalance: debt.transactions.reduce((sum, entry) => sum + (entry.type === 'lent' ? entry.amount : -entry.amount), 0) }))
      .filter(debt => debt.transactions.length)

  const filteredDebts=shownDebts.filter(person=>person.counterpartyName.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()) && (balanceFilter==='all' || (balanceFilter==='lent'?person.transactions.some(e=>e.type==='lent'):balanceFilter==='borrowed'?person.transactions.some(e=>e.type==='borrowed'):person.transactions.some(e=>e.type==='lent')&&person.transactions.some(e=>e.type==='borrowed'))))

  return (
    <div className="page-shell mx-auto w-full max-w-6xl animate-in fade-in duration-300 pb-32">
      <PageHeader title="Debts & IOUs" description="Track money you owe and are owed" icon={<Users className="text-indigo-400" />} action={<div className="flex gap-2"><label className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 text-xs text-slate-300"><Wallet className="h-3.5 w-3.5" /><AppSelect aria-label="Filter debts by split group" value={groupFilter} onChange={event => setGroupFilter(event.target.value)} className="max-w-32 bg-transparent py-2 text-xs text-inherit outline-none"><option value="all" className="text-slate-900">All groups</option>{groups.map(group => <option key={group.id} value={group.id} className="text-slate-900">{group.name}</option>)}</AppSelect></label><button type="button" onClick={() => setSplitOpen(true)} className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-2 text-sm font-bold text-white hover:bg-emerald-400"><Plus className="h-4 w-4" /><span>Split Bill</span></button></div>} actionClassName="sm:w-auto" />

      <SplitChangeRequests />
      <div className="people-debt-filters">
        <label><span>Find a person</span><input aria-label="Find a person" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search names..." /></label>
        <label><span>Balances</span><AppSelect aria-label="Filter people by balance" value={balanceFilter} onChange={e=>setBalanceFilter(e.target.value)}><option value="all">All people</option><option value="lent">Owed to you</option><option value="borrowed">You owe</option><option value="both">Both directions</option></AppSelect></label>
      </div>
      {isLoading ? <div className="flex justify-center py-20"><Loader2 className="h-8 w-8 animate-spin text-[var(--brand-primary)]" /></div>
        : filteredDebts.length === 0 ? <div className="surface-panel rounded-3xl py-16 text-center"><Users className="mx-auto mb-4 h-10 w-10 text-[var(--muted)]" /><p className="text-[var(--muted)]">No people match these filters.</p></div>
        : <div className="people-debt-grid">{filteredDebts.map(contact=>{
          const isExpanded=Boolean(expanded[contact.key]),[personKind,personId]=contact.key.split(':')
          const lent=contact.transactions.filter(e=>e.type==='lent').reduce((sum,e)=>sum+e.amount,0),borrowed=contact.transactions.filter(e=>e.type==='borrowed').reduce((sum,e)=>sum+e.amount,0)
          const money=(value:number)=>`\u20B9${formatIndianNumber(value)}`
          return <article key={contact.key} className="surface-panel people-debt-card">
            <div className="people-debt-heading"><span className="people-debt-avatar" aria-hidden="true">{contact.counterpartyName.trim().charAt(0)}</span><div><h2>{contact.counterpartyName}</h2><p>{contact.transactions.length} outstanding {contact.transactions.length===1?'entry':'entries'}</p></div>{(()=>{const payable=contact.transactions.filter(e=>e.type==='lent'&&e.isPayable);return <div className="relative ml-auto"><button type="button" aria-label={`Actions for ${contact.counterpartyName}`} aria-haspopup="menu" aria-expanded={personMenu===contact.key} onClick={()=>setPersonMenu(current=>current===contact.key?null:contact.key)} className="rounded-full p-1.5 text-[var(--muted)] hover:bg-white/10"><MoreHorizontal size={18}/></button>{personMenu===contact.key&&<div role="menu" className="absolute right-0 top-full z-20 mt-1 min-w-44 rounded-xl border border-white/10 bg-slate-900 p-1 shadow-xl"><button type="button" role="menuitem" disabled={!payable.length} onClick={()=>{setPersonMenu(null);setRepaying({title:`Mark ${contact.counterpartyName} as paid`,items:payable.map(e=>({obligationId:e.id,personName:contact.counterpartyName,description:e.description,outstanding:e.amount,payable:true}))})}} className="block w-full rounded-lg px-3 py-2 text-left text-sm text-slate-200 hover:bg-white/10 disabled:opacity-40">Mark as paid{!payable.length?' (nothing due)':''}</button></div>}</div>})()}</div>
            <div className="people-debt-net"><span>{contact.netBalance===0?'Balanced net':contact.netBalance>0?'Net owed to you':'Net you owe'}</span><strong><AnimatedNumber value={Math.abs(contact.netBalance)} format={money}/></strong></div>
            <div className="people-debt-totals"><div><span>Owed to you</span><strong>{money(lent)}</strong></div><div><span>You owe</span><strong>{money(borrowed)}</strong></div></div>
            <div className="people-debt-actions"><button type="button" aria-expanded={isExpanded} onClick={()=>toggleExpand(contact.key)}>{isExpanded?'Hide entries':'Show entries'}{isExpanded?<ChevronUp size={15}/>:<ChevronDown size={15}/>}</button><Link to={`/customers/${personId}?kind=${personKind==='contact'?'contact':'profile'}`} aria-label={`Open ${contact.counterpartyName} People 360`}>360 view <ArrowUpRight size={15}/></Link></div>
            {isExpanded&&<div className="people-debt-history">{contact.transactions.map(entry=><div key={entry.id}><div><p>{entry.description}</p><small>{formatIndiaDate(entry.created_at)}{entry.isSplitShare?' \u00b7 Split bill':''}</small></div><strong>{money(entry.amount)}</strong>{entry.isPayable&&<button type="button" onClick={()=>setSettling(entry.obligation)}>{entry.type==='lent'?'Record received':'Settle / Pay'}</button>}</div>)}</div>}
          </article>
        })}</div>}
      <SplitExpenseModal isOpen={splitOpen} onClose={() => { setSplitOpen(false); void fetchDebts() }} onSuccess={() => { void fetchDebts() }} />
      <RecordRepaymentsModal isOpen={Boolean(repaying)} title={repaying?.title || 'Mark as paid'} eyebrow="Debts & IOUs" description="Record what each person has already paid you, and the account it went into." items={repaying?.items ?? NO_ITEMS} onClose={() => setRepaying(null)} onRecorded={() => { setRepaying(null); void fetchDebts() }} />
      <SettleDebtModal isOpen={Boolean(settling)} obligation={settling} onClose={() => { setSettling(null); void fetchDebts() }} />
      <span className="sr-only">Signed in as {currentUserId || 'loading'}</span>
    </div>
  )
}
