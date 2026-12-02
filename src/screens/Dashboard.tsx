import {VaultBalanceVisibilityProvider,useVaultBalanceVisibility,VaultBalanceStatus} from '../components/VaultBalanceVisibility'
import DateInput from '../components/ui/DateInput'
import { useDashboardRange } from '../hooks/useDashboardRange'
import { selectExposure } from '../lib/dashboardExposure'
import { cacheColorLuminance, createContrastScheduler } from '../lib/contrastPerformance'
import AnimatedNumber from '../components/motion/AnimatedNumber'
import React, { useState, useEffect, useRef, useCallback } from 'react'
import { ArrowRightLeft, TrendingUp, CalendarDays, Landmark, Eye, EyeOff, ArrowDownLeft, ArrowUpRight, Wallet, CreditCard, ChevronRight, Gauge, ShieldCheck, Clock3, Users, UserRound, PiggyBank, List, ChartNoAxesCombined } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { usePageOwnerId, usePageDataRevision, usePageSnapshot } from '../lib/pageData'
import { Link, useNavigate } from 'react-router-dom'
import { formatIndiaDate, toIndiaDateInputValue } from '../lib/financeDate'
import { buildReportPath } from '../lib/reportNavigation'
import PageHeader from '../components/PageHeader'
import PageHeaderControls from '../components/PageHeaderControls'
import { CompactCoverage, CompactFlow, RangeStatus } from '../components/visuals/VisualPrimitives'
import ExpandableDashboardAnalysis from '../components/dashboard/ExpandableDashboardAnalysis'
import LiquidGlassSwitcher from '../components/ui/LiquidGlassSwitcher'
import { liquidGlassItemProps } from '../components/ui/liquidGlassSwitcherItem'
import PageGuidance from '../components/PageGuidance'
import { buildCashFlowBuckets, type CashFlowBucket } from '../lib/dashboardCashFlow'
import { useDashboardInsightsContext } from '../lib/dashboardInsights'
import { formatINR } from '../lib/formatCurrency'
import { useSavingsVaults } from '../hooks/useSavingsVaults'
import { vaultFinancialPosition } from '../lib/vaultAccounting'
import MaskedVaultBalance from '../components/MaskedVaultBalance'
import { useAnimatedValue } from '../hooks/useAnimatedValue'
import { MotionEntryContext } from '../lib/motionEntry'

const loadVisualIntelligence = () => import('../components/dashboard/VisualIntelligenceGrid')
const VisualIntelligenceGrid = React.lazy(loadVisualIntelligence)
const warmVisualIntelligence = () => { void loadVisualIntelligence().catch(() => {}) }

export default function Dashboard() {
  return <DashboardEditorial />
}

function DashboardEditorial() {
  const navigate = useNavigate()
  const sharedInsights = useDashboardInsightsContext()
  const savingsVaults = useSavingsVaults()
  const dashboardSelectionRef = useRef<HTMLElement>(null)
  const [selectionContrast, setSelectionContrast] = useState<'light-ink' | 'dark-ink'>('light-ink')
  const viewerId=usePageOwnerId()
  const dataRevision=usePageDataRevision()
  const todayForSummary=toIndiaDateInputValue()
  const loadSummary=useCallback(async()=>{
    const [balanceResult,accountResult,emiResult,chittiResult,membership]=await Promise.all([
      supabase.from('account_balances').select('id,balance'),
      supabase.from('accounts').select('id,owner_id,secondary_owner_id,name,type,credit_limit,credit_limit_group_id'),
      supabase.from('recurring_emis').select('id,name,amount,total_principal,start_date,end_date,status,type,owner_id,owner_months_paid,counterparty_months_paid,counterparty_profile_id').eq('status','ACTIVE'),
      supabase.from('chittis').select('id,name,monthly_installment,start_date,duration_months,months_paid,payout_received,received_month_number,status').eq('status','ACTIVE'),
      supabase.from('account_members').select('account_id').eq('status','ACCEPTED'),
    ])
    for(const result of [balanceResult,accountResult,emiResult,chittiResult,membership]) if(result.error) throw result.error
    const balances=new Map((balanceResult.data || []).map(row=>[row.id,Number(row.balance)]))
    const accounts=(accountResult.data || []).map(account=>({...account,balance:balances.get(account.id) ?? 0}))
    const accountIds=new Set(accounts.map(account=>account.id))
    const jointAccountIds=new Set([
      ...(membership.data || []).map(row=>row.account_id).filter(id=>accountIds.has(id)),
      ...accounts.filter(account=>account.secondary_owner_id).map(account=>account.id),
    ])
    const activeEmis=emiResult.data || [],activeChittis=(chittiResult.data || []).filter(row=>Number(row.months_paid || 0)<Number(row.duration_months || 0))
    const [year,month]=todayForSummary.split('-').map(Number),viewMonth=year*12+month-1
    const emiForMonth=(at:number)=>activeEmis.reduce((sum,emi)=>{
      const [sy,sm]=emi.start_date.split('-').map(Number)
      if(at<sy*12+sm-1) return sum
      if(emi.end_date){const [ey,em]=emi.end_date.split('-').map(Number);if(at>ey*12+em-1) return sum}
      return sum+Number(emi.amount)
    },0)
    const chittiForMonth=(at:number)=>activeChittis.reduce((sum,row)=>{
      const [sy,sm]=row.start_date.split('-').map(Number),first=sy*12+sm-1
      return at>=first && at<=first+row.duration_months-1 ? sum+Number(row.monthly_installment) : sum
    },0)
    const emiOutflow=emiForMonth(viewMonth),chittiOutflow=chittiForMonth(viewMonth)
    return {accounts,jointAccountIds,activeEmis,activeChittis,netWorth:(balanceResult.data || []).reduce((sum,row)=>sum+Number(row.balance),0),liquidCash:accounts.filter(row=>['bank','cash','wallet'].includes(row.type)).reduce((sum,row)=>sum+row.balance,0),emiOutflow,chittiOutflow,upcomingOutflow:emiOutflow+chittiOutflow,nextMonthOutflow:emiForMonth(viewMonth+1)+chittiForMonth(viewMonth+1)}
  },[todayForSummary])
  const summary=usePageSnapshot(`dashboard:summary:${todayForSummary}`,loadSummary)
  const accounts=summary.data?.accounts || [],jointAccountIds=summary.data?.jointAccountIds || new Set<string>(),activeEmis=summary.data?.activeEmis || [],activeChittis=summary.data?.activeChittis || []
  const netWorth=summary.data?.netWorth || 0,liquidCash=summary.data?.liquidCash || 0,upcomingOutflow=summary.data?.upcomingOutflow || 0,nextMonthOutflow=summary.data?.nextMonthOutflow || 0,emiOutflow=summary.data?.emiOutflow || 0,chittiOutflow=summary.data?.chittiOutflow || 0
  const accountsLoaded=Boolean(summary.data)
  const loadRecent=useCallback(async()=>{
    const result=await supabase.from('transactions').select('id,amount,fee_amount,description,created_at,from_account_id,to_account_id,tagged_profile_id,contact_id,category_id,savings_vault_movement_id').eq('owner_id',viewerId).eq('status','COMPLETED').order('created_at',{ascending:false}).limit(25)
    if(result.error) throw result.error
    const rows=result.data || []
    const pIds=[...new Set(rows.flatMap(row=>row.tagged_profile_id?[row.tagged_profile_id]:[]))],cIds=[...new Set(rows.flatMap(row=>row.contact_id?[row.contact_id]:[]))],categoryIds=[...new Set(rows.flatMap(row=>row.category_id?[row.category_id]:[]))]
    const [profiles,contacts,categories]=await Promise.all([
      pIds.length?supabase.rpc('profile_labels',{p_profile_ids:pIds}):Promise.resolve({data:[],error:null}),
      cIds.length?supabase.from('contacts').select('id,name').in('id',cIds):Promise.resolve({data:[],error:null}),
      categoryIds.length?supabase.from('transaction_categories').select('id,name').in('id',categoryIds):Promise.resolve({data:[],error:null}),
    ])
    for(const result of [profiles,contacts,categories]) if(result.error) throw result.error
    const names=new Map<string,string>()
    profiles.data?.forEach((row:any)=>names.set(row.id,row.full_name || row.username || 'User'))
    contacts.data?.forEach(row=>names.set(row.id,row.name));categories.data?.forEach(row=>names.set('category:'+row.id,row.name))
    return rows.map(row=>({...row,type:row.savings_vault_movement_id?'transfer':!row.from_account_id?'income':!row.to_account_id?'expense':'transfer',taggedName:names.get(row.tagged_profile_id || row.contact_id) || null,categoryName:row.category_id?names.get('category:'+row.category_id) || 'Category':null}))
  },[viewerId])
  const {data:recentTx=[]}=usePageSnapshot('dashboard:recent',loadRecent)
  const [dashboardView, setDashboardView] = useState<'bank' | 'my360'>('bank')
  const [accountTab, setAccountTab] = useState<'all' | 'liquid' | 'credit' | 'chitti'>('all')
  const [transactionTab, setTransactionTab] = useState<'all' | 'income' | 'expense' | 'transfer'>('all')
  const [showMoreActivity, setShowMoreActivity] = useState(false)
  const [privacyMode, setPrivacyMode] = useState(false)
  const [rangeStart, setRangeStart] = useState(() => `${toIndiaDateInputValue().slice(0, 7)}-01`)
  const [rangeEnd, setRangeEnd] = useState(() => toIndiaDateInputValue())
  const [dashboardRefresh, setDashboardRefresh] = useState(0)
  const range = useDashboardRange(viewerId, dataRevision+dashboardRefresh, rangeStart, rangeEnd)
  const { transactions: rangeTransactions, buckets: cashFlowDays, granularity: cashFlowGranularity, loadedRange, loading: rangeLoading, error: rangeError } = range
  const monthIncome = rangeTransactions.reduce((sum, tx) => sum + (!tx.from_account_id ? Number(tx.amount) : 0), 0)
  const monthExpenses = rangeTransactions.reduce((sum, tx) => sum + (!tx.to_account_id ? Number(tx.amount) : 0) + Number(tx.fee_amount || 0), 0)

  const displayedNetWorth = sharedInsights && !sharedInsights.loading ? sharedInsights.netWorth : netWorth+savingsVaults.position.separateAssets
  const displayedLiquidCash = sharedInsights && !sharedInsights.loading ? sharedInsights.liquidBalance : vaultFinancialPosition(savingsVaults.vaults,liquidCash).spendableBalance
  const displayedUpcomingOutflow = sharedInsights && !sharedInsights.loading ? sharedInsights.datedCommitments30Day : upcomingOutflow
  const safeToSpend = displayedLiquidCash - displayedUpcomingOutflow
  const nextMonthSafeToSpend = displayedLiquidCash - nextMonthOutflow
  const savingsRate = monthIncome > 0 ? ((monthIncome - monthExpenses) / monthIncome) * 100 : null
  const obligationBurden = displayedLiquidCash > 0 ? (displayedUpcomingOutflow / displayedLiquidCash) * 100 : null
  const selectedPeriod = `${formatIndiaDate(rangeStart, { month: 'short', day: 'numeric' })}  â€“  ${formatIndiaDate(rangeEnd, { month: 'short', day: 'numeric', year: 'numeric' })}`
  const maxFlowBar = Math.max(1, ...cashFlowDays.flatMap(day => [day.income, day.expense]))
  const today = toIndiaDateInputValue()
  const [todayYear, todayMonth] = today.split('-').map(Number)
  const nextMonthDate = new Date(Date.UTC(todayYear, todayMonth, 15, 6))
  const nextMonthLabel = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(nextMonthDate)
  const money = (value: number, decimals = 0) => privacyMode ? 'â€¢â€¢â€¢â€¢â€¢â€¢' : formatINR(value, decimals)
  const matchesQuickRange = (days: number | 'month' | 'year') => {
    const end = toIndiaDateInputValue()
    const [year, month, day] = end.split('-').map(Number)
    const start = days === 'month' ? `${end.slice(0, 7)}-01` : days === 'year' ? `${year}-01-01` : new Date(Date.UTC(year, month - 1, day - days + 1)).toISOString().slice(0, 10)
    return rangeStart === start && rangeEnd === end
  }
  const setQuickRange = (days: number | 'month' | 'year') => {
    const end = toIndiaDateInputValue()
    const [year, month, day] = end.split('-').map(Number)
    const start = days === 'month' ? `${end.slice(0, 7)}-01` : days === 'year' ? `${year}-01-01` : new Date(Date.UTC(year, month - 1, day - days + 1)).toISOString().slice(0, 10)
    setRangeStart(start); setRangeEnd(end)
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'p' || event.altKey || event.ctrlKey || event.metaKey) return
      if (event.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) return
      setPrivacyMode(current => !current)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const liquidAccounts = accounts.filter(account => ['bank', 'cash', 'wallet'].includes(account.type))
  const creditAccounts = accounts.filter(account => ['credit', 'credit_card', 'pay_later', 'loan'].includes(account.type))
  const visibleAccounts = accountTab === 'liquid' ? liquidAccounts : accountTab === 'credit' ? creditAccounts : accounts
  const filteredTransactions = recentTx.filter(tx => transactionTab === 'all' || tx.type === transactionTab)
  const shownTransactions = showMoreActivity ? filteredTransactions : filteredTransactions.slice(0, 5)
  const composition = [
    { label: 'Banks', value: liquidAccounts.filter(account => account.type === 'bank').reduce((sum, account) => sum + Math.max(0, Number(account.balance)), 0), color: 'var(--ed-coral)' },
    { label: 'Cash & wallets', value: liquidAccounts.filter(account => ['cash', 'wallet'].includes(account.type)).reduce((sum, account) => sum + Math.max(0, Number(account.balance)), 0), color: 'var(--ed-teal)' },
    { label: 'Borrowing', value: creditAccounts.reduce((sum, account) => sum + Math.max(0, -Number(account.balance)), 0), color: 'var(--ed-coral)' },
    { label: 'Other', value: accounts.filter(account => !['bank', 'cash', 'wallet', 'credit', 'credit_card', 'pay_later', 'loan'].includes(account.type)).reduce((sum, account) => sum + Math.max(0, Number(account.balance)), 0), color: 'var(--ed-ink)' },
  ]
  const compositionTotal = composition.reduce((sum, item) => sum + item.value, 0)

  return <EditorialBoard {...{ navigate, insights: sharedInsights, netWorth: displayedNetWorth, liquidCash: displayedLiquidCash, upcomingOutflow: displayedUpcomingOutflow, nextMonthOutflow, emiOutflow, chittiOutflow, obligationBurden, monthIncome, monthExpenses, savingsRate, accounts, jointAccountIds, dashboardView, setDashboardView, activeEmis, activeChittis, accountsLoaded, viewerId, recentTx, rangeTransactions, rangeLoading, rangeError, loadedRange, retryRange: () => setDashboardRefresh(value => value + 1), accountTab, setAccountTab, transactionTab, setTransactionTab, showMoreActivity, setShowMoreActivity, privacyMode, setPrivacyMode, rangeStart, rangeEnd, setRangeStart, setRangeEnd, cashFlowDays, cashFlowGranularity, selectedPeriod, maxFlowBar, safeToSpend, nextMonthSafeToSpend, nextMonthLabel, money, matchesQuickRange, setQuickRange, liquidAccounts, creditAccounts, visibleAccounts, composition, compositionTotal, filteredTransactions, shownTransactions, savingsVaults: savingsVaults.vaults, excludedVaultBalance: savingsVaults.excludedBalance }} />

}

function useCountUpValue(value: number, entry: number) {
  return useAnimatedValue(Number.isFinite(value) ? value : 0, 1800, `value:${value}`, entry)
}

function EditorialBoard(p: any) {
  const [dashboardPresentation, setDashboardPresentation] = useState<'data' | 'visual'>('data')
  const [motionEntry, setMotionEntry] = useState(0)
  const selectPresentation = (next: 'data' | 'visual') => {
    if (next === dashboardPresentation) return
    setMotionEntry(entry => entry + 1)
    setDashboardPresentation(next)
  }
  const dashboardSelectionRef = useRef<HTMLElement>(null)
  const visualRangeRef = useRef<HTMLElement>(null)
  const [selectionContrast, setSelectionContrast] = useState<'light-ink' | 'dark-ink'>('light-ink')
  const [visualRangeContrast, setVisualRangeContrast] = useState<'light-ink' | 'dark-ink'>('light-ink')
  useEffect(() => {
    const navs = [dashboardSelectionRef.current, visualRangeRef.current].filter((nav): nav is HTMLElement => Boolean(nav))
    if (!navs.length) return
    const luminance = (r: number, g: number, b: number) => {
      const linear = [r, g, b].map(value => {
        const channel = value / 255
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]
    }
    const colorCanvas = document.createElement('canvas')
    colorCanvas.width = colorCanvas.height = 1
    const colorContext = colorCanvas.getContext('2d', { willReadFrequently: true })
    const readBackground = cacheColorLuminance((color: string) => {
      if (!colorContext || color === 'transparent') return null
      colorContext.clearRect(0, 0, 1, 1)
      colorContext.fillStyle = '#fff'
      colorContext.fillStyle = color
      colorContext.fillRect(0, 0, 1, 1)
      const overWhite = colorContext.getImageData(0, 0, 1, 1).data
      colorContext.clearRect(0, 0, 1, 1)
      colorContext.fillStyle = '#000'
      colorContext.fillStyle = color
      colorContext.fillRect(0, 0, 1, 1)
      const overBlack = colorContext.getImageData(0, 0, 1, 1).data
      const alpha = 1 - (overWhite[0] - overBlack[0]) / 255
      if (alpha < 0.08) return null
      const channels = [0, 1, 2].map(index => Math.max(0, Math.min(255, overBlack[index] / alpha)))
      return luminance(channels[0], channels[1], channels[2])
    })
    const colorAt = (nav: HTMLElement, x: number, y: number) => {
      const previousPointerEvents = nav.style.pointerEvents
      nav.style.pointerEvents = 'none'
      const stack = document.elementsFromPoint(x, y)
      nav.style.pointerEvents = previousPointerEvents
      for (const element of stack) {
        if (nav.contains(element)) continue
        for (let node: Element | null = element; node; node = node.parentElement) {
          const background = getComputedStyle(node).backgroundColor
          const sampled = readBackground(background)
          if (sampled !== null) return sampled
        }
      }
      return readBackground(getComputedStyle(document.body).backgroundColor) ?? 0.5
    }
    const contrastScheduler = createContrastScheduler(() => {
        for (const [nav, setContrast] of [
          [dashboardSelectionRef.current, setSelectionContrast],
          [visualRangeRef.current, setVisualRangeContrast],
        ] as const) {
          if (!nav) continue
          const bounds = nav.getBoundingClientRect()
          if (bounds.width < 1 || bounds.height < 1 || bounds.bottom < 0 || bounds.top > innerHeight) continue
          const points = [[0.12, 0.5], [0.32, 0.5], [0.5, 0.5], [0.68, 0.5], [0.88, 0.5]] as const
          const average = points.reduce((total, [x, y]) => total + colorAt(
            nav,
            Math.max(0, Math.min(window.innerWidth - 1, bounds.left + bounds.width * x)),
            Math.max(0, Math.min(window.innerHeight - 1, bounds.top + bounds.height * y))
          ), 0) / points.length
          // Match the nearby surface: white ink over dark cards, dark ink over light backgrounds.
          setContrast(average < 0.48 ? 'light-ink' : 'dark-ink')
        }
      })
    const updateContrast = contrastScheduler.schedule
    updateContrast()
    window.addEventListener('scroll', updateContrast, { capture: true, passive: true })
    window.addEventListener('resize', updateContrast, { passive: true })
    return () => {
      window.removeEventListener('scroll', updateContrast, true)
      window.removeEventListener('resize', updateContrast)
      contrastScheduler.dispose()
    }
  }, [])
  const [netWorthView, setNetWorthView] = useState<'composition' | 'runway'>('composition')
  const [commitmentView, setCommitmentView] = useState<'monthly' | 'coverage'>('monthly')
  const [cashFlowMode, setCashFlowMode] = useState<'flow' | 'budget' | 'savings'>('flow')
  const [exposureFilter, setExposureFilter] = useState<'all' | 'receivable' | 'payable'>('all')
  const money = p.money as (n: number, d?: number) => string
  const group = 'ed-panel rounded-[1.35rem] border p-5 sm:p-6'
  const insights = p.insights
  const isMy360 = p.dashboardView === 'my360'
  const jointIds = p.jointAccountIds as Set<string>
  const jointAccounts = (p.accounts || []).filter((account: any) => jointIds.has(account.id))
  const scopedAccounts = isMy360
    ? (p.accounts || []).filter((account: any) => account.owner_id === p.viewerId && !jointIds.has(account.id))
    : (p.accounts || [])
  const accountScopeLiquid = scopedAccounts.filter((account: any) => ['bank', 'cash', 'wallet'].includes(account.type)).reduce((sum: number, account: any) => sum + Math.max(0, Number(account.balance || 0)), 0)
  const vaultPosition = vaultFinancialPosition(p.savingsVaults || [],accountScopeLiquid)
  const grossScopeLiquid = accountScopeLiquid + vaultPosition.separateAssets
  const reservedVaultFunds = vaultPosition.reservedBalance
  const scopeLiquid = vaultPosition.spendableBalance
  const vaultEarmarkShortfall = vaultPosition.earmarkShortfall
  const scopeCreditDebt = scopedAccounts.filter((account: any) => ['credit', 'credit_card', 'pay_later', 'loan'].includes(account.type)).reduce((sum: number, account: any) => sum + Math.max(0, -Number(account.balance || 0)), 0)
  const scopeP2PDebt = Number(insights?.payableTotal || 0)
  const scopeDebt = scopeCreditDebt + scopeP2PDebt
  const scopeNetWorth = grossScopeLiquid - scopeDebt
  const creditRows = (insights?.accounts || []).filter((account: any) => account.isCredit)
  const creditScopeAccounts = isMy360
    ? (p.accounts || []).filter((account: any) => account.owner_id === p.viewerId || jointIds.has(account.id))
    : (p.accounts || [])
  const scopedCreditRows = creditRows.filter((account: any) => creditScopeAccounts.some((row: any) => row.id === account.id))
  const seenCreditLines = new Set<string>()
  const uniqueCreditLines = scopedCreditRows.filter((account: any) => {
    const key = account.creditLimitGroupId || account.id
    if (seenCreditLines.has(key)) return false
    seenCreditLines.add(key)
    return true
  })
  const creditLimitTotal = uniqueCreditLines.reduce((sum: number, account: any) => sum + Number(account.sharedCreditLimit || 0), 0)
  const creditOutstandingTotal = uniqueCreditLines.reduce((sum: number, account: any) => sum + Number(account.sharedCreditOutstanding || 0), 0)
  const availableCreditTotal = uniqueCreditLines.reduce((sum: number, account: any) => sum + Number(account.sharedAvailableCredit || 0), 0)
  const aggregateCreditUtilization = creditLimitTotal > 0 ? creditOutstandingTotal / creditLimitTotal * 100 : null
  const balanceDistributionTotal = grossScopeLiquid + scopeDebt
  const liquidShare = balanceDistributionTotal > 0 ? grossScopeLiquid / balanceDistributionTotal * 100 : 0
  const scopeComposition = [
    { label: 'Spendable cash', value: scopeLiquid, color: 'var(--ed-teal)' },
    { label: 'Reserved vault funds', value: reservedVaultFunds, color: 'var(--ed-coral)' },
    { label: 'Credit & loans', value: scopeCreditDebt, color: 'var(--ed-coral)' },
    { label: 'P2P payable', value: scopeP2PDebt, color: '#60a5fa' },
  ]
  const liquidCommitment = Number(p.emiOutflow || 0) + Number(p.chittiOutflow || 0)
  const monthlySafeLeftover = Number(p.liquidCash || 0) - liquidCommitment
  const monthlyCommitmentShare = Number(p.liquidCash || 0) > 0 ? liquidCommitment / Number(p.liquidCash) * 100 : null
  const today = insights?.asOfDate || toIndiaDateInputValue()
  const horizon = new Date(`${today}T00:00:00Z`)
  horizon.setUTCDate(horizon.getUTCDate() + 30)
  const horizonDate = horizon.toISOString().slice(0, 10)
  const unassignedRows = (insights?.unassignedOccurrences || []) as Array<{ scheduleId: string; dueDate: string; amount: number }>
  const unassignedScheduleCount = new Set(unassignedRows.map(item => item.scheduleId)).size
  const unassignedDated30 = unassignedRows.filter(item => item.dueDate && item.dueDate >= today && item.dueDate <= horizonDate).reduce((sum, item) => sum + Number(item.amount || 0), 0)
  const undatedMonthlyEstimate = Number(insights?.unassignedUndatedMonthlyEstimate || 0)
  const coveredAccounts = ((insights?.accounts || []) as any[]).filter(account => account.isLiquid && Number(account.dated30DayDebits || 0) > 0)
  const linkedCoverageSufficient = coveredAccounts.length > 0 && coveredAccounts.every(account => Number(account.balanceAfterDated30DayDebits) >= 0)
  const accountKinds: Record<string, string> = { bank: 'Bank', cash: 'Cash', wallet: 'Wallet', credit: 'Credit card', credit_card: 'Credit card', pay_later: 'Pay later', loan: 'Loan' }
  const accountViewRows = p.accountTab === 'chitti' ? p.activeChittis.map((item: any) => ({ id: item.id, name: item.name, type: 'chitti', balance: Number(item.monthly_installment), href: '/chittis' })) : p.visibleAccounts
  const accountInsightsById = new Map(((insights?.accounts || []) as any[]).map(account => [account.id, account]))
  const budgetRows = (insights?.budgets || []) as Array<{ categoryId: string; categoryName: string; spent: number; available: number; remaining: number; utilizationPercent: number; projectedMonthEnd: number; carryover: number }>
  const savingsGoalRows = (insights?.savingsGoals || []) as Array<{ id: string; name: string; progressPercent: number; targetGap: number; targetDate: string | null; requiredMonthlyContribution: number | null }>
  const cashFlowModes = [
    { key: 'flow', label: 'Flow' },
    ...(budgetRows.length ? [{ key: 'budget', label: 'Budget Pace' }] : []),
    ...(savingsGoalRows.length ? [{ key: 'savings', label: 'Saving Pace' }] : []),
  ]
  const activeCashFlowMode = cashFlowModes.some(mode => mode.key === cashFlowMode) ? cashFlowMode : 'flow'
  const budgetSpent = budgetRows.reduce((sum, row) => sum + row.spent, 0)
  const budgetAvailable = budgetRows.reduce((sum, row) => sum + row.available, 0)
  const budgetProjectedMonthEnd = budgetRows.reduce((sum, row) => sum + row.projectedMonthEnd, 0)
  const topBudgetRows = [...budgetRows].sort((a, b) => b.utilizationPercent - a.utilizationPercent).slice(0, 4)
  const requiredSavingsPace = savingsGoalRows.reduce((sum, goal) => sum + Number(goal.requiredMonthlyContribution || 0), 0)
  const savingsCapacity = Number(insights?.recentMonthlyNetSavings || 0)
  const counterparties = selectExposure(insights?.counterparties || [], exposureFilter)
  const shownFeeTotal = (p.shownTransactions || []).reduce((sum: number, tx: any) => sum + Number(tx.fee_amount || 0), 0)
  const nextOccurrenceFor = (scheduleId: string) => insights?.nextOccurrenceBySchedule?.[scheduleId]
  const emiDurationMonths = (item: any) => {
    if (item.start_date && item.end_date) {
      const [sy, sm] = item.start_date.slice(0, 7).split('-').map(Number)
      const [ey, em] = item.end_date.slice(0, 7).split('-').map(Number)
      return Math.max(1, (ey - sy) * 12 + em - sm + 1)
    }
    return Number(item.total_principal) > 0 && Number(item.amount) > 0 ? Math.ceil(Number(item.total_principal) / Number(item.amount)) : null
  }
  const scheduleRows = [
    ...p.activeChittis.map((item: any) => ({ ...item, scheduleType: 'Chitti', installment: Number(item.monthly_installment), paid: Number(item.months_paid || 0), duration: Number(item.duration_months || 0), remaining: Math.max(0, Number(item.duration_months || 0) - Number(item.months_paid || 0)), href: '/chittis', isChitti: true })),
    ...p.activeEmis.map((item: any) => {
      const duration = emiDurationMonths(item)
      const paid = item.owner_id === p.viewerId ? Number(item.owner_months_paid || 0) : Number(item.counterparty_months_paid || 0)
      return { ...item, scheduleType: 'Recurring EMI', installment: Number(item.amount), paid, duration, remaining: duration == null ? null : Math.max(0, duration - paid), href: '/calendar', isChitti: false }
    }),
  ]
  const focusAccountHref = (account: any) => account.href === '/chittis'
    ? '/chittis'
    : `/accounts?focus=${encodeURIComponent(account.id)}#account-${encodeURIComponent(account.id)}`
  const cashBars = p.cashFlowDays as CashFlowBucket[]
  const chartAccounts = scopedAccounts.map((account: any) => ({ ...account, balance: Number(account.balance || 0) }))
  const chartAccountIds = new Set(chartAccounts.map((account: any) => account.id))
  const chartTransactions = (p.rangeTransactions || []).filter((tx: any) => !isMy360 || [tx.from_account_id, tx.to_account_id].some((id: string | null) => Boolean(id && chartAccountIds.has(id))))
  const dataRangeStart = p.loadedRange?.start || p.rangeStart
  const dataRangeEnd = p.loadedRange?.end || p.rangeEnd
  const chartCashBars = isMy360
    ? buildCashFlowBuckets(chartTransactions.map((tx: any) => ({ ...tx, date: toIndiaDateInputValue(new Date(tx.created_at)) })), dataRangeStart, dataRangeEnd).buckets
    : cashBars
  const rangeIncome = cashBars.reduce((sum, bucket) => sum + Number(bucket.income || 0), 0)
  const rangeExpenses = cashBars.reduce((sum, bucket) => sum + Number(bucket.expense || 0), 0)
  const formatBucketLabel = (bucket: CashFlowBucket) => p.cashFlowGranularity === 'month'
    ? formatIndiaDate(`${bucket.start.slice(0, 7)}-15`, { month: 'short', year: '2-digit' })
    : formatIndiaDate(bucket.start, { month: 'short', day: 'numeric' })
  const bucketDescription = (bucket: CashFlowBucket) => bucket.start === bucket.end
    ? bucket.start
    : `${bucket.start} through ${bucket.end}`
  return <MotionEntryContext.Provider value={motionEntry}><div className="page-shell dashboard-editorial mx-auto w-full max-w-[1500px] pb-32" data-rr-motion-entry={motionEntry} data-privacy-mode={p.privacyMode ? 'true' : 'false'}>
    <PageHeader title="Financial overview" icon={<TrendingUp />} />
    <PageHeaderControls><nav ref={dashboardSelectionRef} data-contrast={selectionContrast} className="dashboard-selection-nav" aria-label="Dashboard view selection">
      <LiquidGlassSwitcher activeKey={p.dashboardView} label="360 dashboard views" role="tablist" className="dashboard-selection-group dashboard-360-switcher">
        <button type="button" {...liquidGlassItemProps('bank', p.dashboardView === 'bank', 'min-h-11 flex-1 justify-center gap-2 px-3 text-sm font-bold')} role="tab" aria-selected={p.dashboardView === 'bank'} onClick={() => p.setDashboardView('bank')}><Landmark className="h-4 w-4" />Bank 360</button>
        <button type="button" {...liquidGlassItemProps('my360', p.dashboardView === 'my360', 'min-h-11 flex-1 justify-center gap-2 px-3 text-sm font-bold')} role="tab" aria-selected={p.dashboardView === 'my360'} onClick={() => p.setDashboardView('my360')}><UserRound className="h-4 w-4" />My 360</button>
      </LiquidGlassSwitcher>
      <span className="dashboard-selection-divider" aria-hidden="true" />
      <LiquidGlassSwitcher activeKey={dashboardPresentation} label="Dashboard presentation" role="tablist" className="dashboard-selection-group dashboard-presentation-switcher">
        <button type="button" {...liquidGlassItemProps('data', dashboardPresentation === 'data', 'min-h-11 flex-1 justify-center gap-2 px-3 text-sm font-semibold')} role="tab" aria-selected={dashboardPresentation === 'data'} onClick={() => selectPresentation('data')}><List className="h-4 w-4" />Data</button>
        <button type="button" {...liquidGlassItemProps('visual', dashboardPresentation === 'visual', 'min-h-11 flex-1 justify-center gap-2 px-3 text-sm font-semibold')} role="tab" aria-selected={dashboardPresentation === 'visual'} onPointerEnter={warmVisualIntelligence} onFocus={warmVisualIntelligence} onClick={() => selectPresentation('visual')}><ChartNoAxesCombined className="h-4 w-4" />Visuals</button>
      </LiquidGlassSwitcher>
    </nav></PageHeaderControls>
    <PageGuidance page="/" />
    {p.accountsLoaded && p.accounts.length === 0 && <section className="dashboard-onboarding ed-panel mb-5 grid gap-5 rounded-[1.35rem] p-5 sm:grid-cols-[1fr_auto] sm:items-center sm:p-6">
      <div className="flex items-start gap-4"><span className="dashboard-onboarding-mark"><Landmark className="h-5 w-5" /></span><div><p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-accent-400">A clear start</p><h2 className="text-lg font-semibold text-[var(--ink)]">Add your first account</h2><p className="mt-1 max-w-xl text-sm leading-6 text-[var(--muted)]">Set a bank, wallet, cash, or credit line with its starting balance. Your dashboard fills in as you record activity.</p></div></div>
      <Link to="/accounts" className="dashboard-onboarding-link liquid-action inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold"><Landmark className="h-4 w-4" /> Create an account</Link>
    </section>}
    {dashboardPresentation === 'visual' ? <section className="ed-chart dashboard-visual-suite rounded-[1.35rem] border p-4 sm:p-6">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3"><div><p className="ed-kicker">Visual intelligence Â· {p.rangeError ? 'Range unavailable' : p.rangeLoading ? 'Updating range...' : p.selectedPeriod}</p><p className="mt-1 text-sm opacity-65">Charts follow the selected 360 view and date range.</p></div><Link className="ed-link shrink-0 text-xs" aria-disabled={Boolean(p.rangeLoading || p.rangeError)} tabIndex={p.rangeLoading || p.rangeError ? -1 : undefined} onClick={event => { if (p.rangeLoading || p.rangeError) event.preventDefault() }} to={buildReportPath({ from: p.rangeStart, to: p.rangeEnd })}>Open report <ChevronRight className="h-4 w-4" /></Link></div>
      {(() => { const options: [string, number | 'month' | 'year'][] = [['7 days', 7], ['30 days', 30], ['This month', 'month'], ['This year', 'year']]; const active = options.find(([, value]) => p.matchesQuickRange(value)); const activeKey = String(active?.[1] ?? ''); return <nav ref={visualRangeRef} data-contrast={visualRangeContrast} className="dashboard-visual-range-nav dashboard-visual-range-nav--inline" aria-label="Visual intelligence date range"><LiquidGlassSwitcher activeKey={activeKey} label="Quick date ranges" className="liquid-switcher--compact">{options.map(([label, value]) => <button key={label} type="button" {...liquidGlassItemProps(String(value), activeKey === String(value))} aria-pressed={p.matchesQuickRange(value)} onPointerDown={event => { if (event.isPrimary && event.pointerType !== 'mouse') p.setQuickRange(value) }} onClick={() => p.setQuickRange(value)}>{label}</button>)}</LiquidGlassSwitcher></nav> })()}
      <React.Suspense fallback={<div role="status" className="grid min-h-[300px] place-items-center text-sm text-[var(--muted)]">Preparing your chartsâ€¦</div>}><VisualIntelligenceGrid rangeError={p.rangeError} onRetry={p.retryRange} dataRangeStart={p.loadedRange?.start} dataRangeEnd={p.loadedRange?.end} updating={p.rangeLoading} ownerId={p.viewerId} transactions={chartTransactions} cashFlowBuckets={chartCashBars} accounts={chartAccounts} vaults={p.savingsVaults} budgets={budgetRows} liquidBalance={scopeLiquid} p2pPayable={scopeP2PDebt} privacyMode={p.privacyMode} rangeStart={p.rangeStart} rangeEnd={p.rangeEnd} setRangeStart={p.setRangeStart} setRangeEnd={p.setRangeEnd} /></React.Suspense>
    </section> : <div className="dashboard-data-grid">
      <HouseholdSnapshot {...{ aggregateCreditUtilization, availableCreditTotal, balanceDistributionTotal, creditOutstandingTotal, grossScopeLiquid, insights, isMy360, jointAccounts, liquidShare, money, motionEntry, netWorthView, p, reservedVaultFunds, scopeComposition, scopeCreditDebt, scopeLiquid, scopeNetWorth, scopeP2PDebt, scopedCreditRows, setNetWorthView }} />
      <section className="ed-commitments dashboard-executive dashboard-hero-card flex min-h-0 flex-col md:col-span-6">
        <div className="flex shrink-0 items-start justify-between gap-3"><div><p className="ed-kicker" tabIndex={0} title="Recurring outflow, upcoming due dates, and account coverage">Commitments &amp; liquidity</p></div><CalendarDays className="h-5 w-5 opacity-60" /></div>
        <LiquidGlassSwitcher activeKey={commitmentView} label="Commitments and liquidity views" className="liquid-switcher--compact mt-3 w-full">
          <button type="button" {...liquidGlassItemProps('monthly', commitmentView === 'monthly', 'min-h-9 flex-1 justify-center px-3 text-center text-xs font-semibold')} aria-pressed={commitmentView === 'monthly'} onClick={() => setCommitmentView('monthly')} title="Monthly schedule estimate; dated debits are explained in Coverage">Monthly Buffer</button>
          <button type="button" {...liquidGlassItemProps('coverage', commitmentView === 'coverage', 'min-h-9 flex-1 justify-center px-3 text-center text-xs font-semibold')} aria-pressed={commitmentView === 'coverage'} onClick={() => setCommitmentView('coverage')}>Next Due &amp; Coverage</button>
        </LiquidGlassSwitcher>
        {commitmentView === 'monthly' ? <><div className="mt-3 grid gap-4 sm:grid-cols-2"><div><p className="text-xs opacity-65">Liquid balance</p><p className="ed-stat mt-1">{<AnimatedNumber value={Number(p.liquidCash)} format={(_motionAmount) => money(_motionAmount)} />}</p></div><div><p className="text-xs opacity-65">This month Â· EMIs &amp; Chittis</p><p className="ed-stat mt-1">âˆ’{<AnimatedNumber value={Number(liquidCommitment)} format={(_motionAmount) => money(_motionAmount)} />}</p></div></div>
          <CompactCoverage balance={Number(p.liquidCash)} committed={liquidCommitment} hidden={p.privacyMode} />
          <div className="ed-forecast mt-3"><div><p className="text-xs opacity-65">Safe leftover this month</p><p className="dashboard-currency-value mt-1 text-xl font-semibold">{<AnimatedNumber value={Number(monthlySafeLeftover)} format={(_motionAmount) => money(_motionAmount)} />}</p><span className="text-[10px] opacity-60">{monthlyCommitmentShare === null ? 'Add a liquid account to compare' : `${monthlyCommitmentShare.toFixed(1)}% of liquid balance committed`}</span></div><div className="ed-forecast-next"><p className="text-xs opacity-65">Next month Â· {p.nextMonthLabel}</p><p className="dashboard-currency-value mt-1 text-lg font-semibold">{<AnimatedNumber value={Number(p.nextMonthSafeToSpend)} format={(_motionAmount) => money(_motionAmount)} />}</p><span className="dashboard-currency-value">{<AnimatedNumber value={Number(p.nextMonthOutflow)} format={(_motionAmount) => money(_motionAmount)} />} scheduled</span></div></div>
          <Link to="/calendar" className="mt-3 flex min-w-0 items-center gap-3 border-t border-[var(--line)] pt-3 transition-colors" title="Open the schedule calendar">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--brand-tint)] text-[var(--brand-primary-active)]"><CalendarDays className="h-4 w-4" /></span>
            <span className="min-w-0 flex-1"><span className="block text-[10px] font-semibold uppercase tracking-wide opacity-60">Next due</span><span className="block truncate text-xs font-semibold">{insights?.nextDatedOccurrence ? insights.nextDatedOccurrence.name : 'No upcoming dated payment'}</span></span>
            {insights?.nextDatedOccurrence && <><span className="shrink-0 text-right text-[10px] opacity-65">{formatIndiaDate(insights.nextDatedOccurrence.dueDate)}</span><strong className="shrink-0 text-xs">{<AnimatedNumber value={Number(insights.nextDatedOccurrence.amount)} format={(_motionAmount) => money(_motionAmount)} />}</strong></>}
            <ChevronRight className="h-4 w-4 shrink-0 opacity-55" />
          </Link>
          </> : <div className="mt-3 min-h-0 flex-1">
            <div className="dashboard-executive-surface flex items-center gap-3 rounded-xl border border-[var(--line)] bg-[var(--surface)]/45 p-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--brand-tint)] text-[var(--brand-primary-active)]"><Clock3 className="h-4 w-4" /></span><div className="min-w-0 flex-1"><p className="text-[10px] font-semibold uppercase tracking-wide opacity-60">Next dated due</p>{insights?.nextDatedOccurrence ? <><p className="truncate text-sm font-semibold">{insights.nextDatedOccurrence.name}</p><p className="text-[10px] opacity-65">{formatIndiaDate(insights.nextDatedOccurrence.dueDate)} Â· {insights.nextDatedOccurrence.status === 'UNCONFIRMED' ? 'Unconfirmed' : 'Scheduled'}</p></> : <p className="text-sm opacity-65">No upcoming dated installment found</p>}</div>{insights?.nextDatedOccurrence && <strong className="dashboard-currency-value shrink-0 text-sm">{<AnimatedNumber value={Number(insights.nextDatedOccurrence.amount)} format={(_motionAmount) => money(_motionAmount)} />}</strong>}<Link to="/calendar" className="ed-link shrink-0 text-[11px]">View schedule <ChevronRight className="h-3.5 w-3.5" /></Link></div>
            <div className="mt-3 flex items-center justify-between gap-2"><div><p className="text-[10px] font-semibold uppercase tracking-wide opacity-60">Dated 30-day coverage</p><p className={`mt-0.5 text-sm font-semibold ${linkedCoverageSufficient ? 'text-emerald-600' : coveredAccounts.length ? 'text-rose-500' : 'opacity-70'}`}>{coveredAccounts.length === 0 ? 'No linked liquid-account debits' : linkedCoverageSufficient ? 'Linked balances cover scheduled debits' : 'One or more accounts may fall short'}</p></div><span className="dashboard-currency-value shrink-0 text-right text-xs font-semibold">{<AnimatedNumber value={Number(insights?.datedCommitments30Day || 0)} format={(_motionAmount) => money(_motionAmount)} />} total</span></div>
            {coveredAccounts.length > 0 && <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">{coveredAccounts.slice(0, 2).map((account: any) => <div key={account.id} className="dashboard-executive-surface flex min-w-0 items-center justify-between gap-2 rounded-lg bg-[var(--surface)]/45 px-2.5 py-1.5 text-[10px]"><span className="truncate font-medium">{account.name}</span><span className="dashboard-currency-value shrink-0">{<AnimatedNumber value={Number(account.dated30DayDebits)} format={(_motionAmount) => money(_motionAmount)} />} due Â· {<AnimatedNumber value={Number(account.balanceAfterDated30DayDebits)} format={(_motionAmount) => money(_motionAmount)} />} left</span></div>)}</div>}
            {(coveredAccounts.length > 2 || unassignedScheduleCount > 0) && <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[10px] opacity-70">{coveredAccounts.length > 2 && <span>+{coveredAccounts.length - 2} linked accounts</span>}{unassignedScheduleCount > 0 && <span className="font-semibold text-amber-700">Unassigned / Undated Â· {unassignedScheduleCount} schedules{unassignedDated30 || undatedMonthlyEstimate ? ` Â· ${money(unassignedDated30)} dated / ${money(undatedMonthlyEstimate)} monthly estimate` : ''}</span>}</div>}
          </div>}
      </section>      <div className="dashboard-ledger-layout"><div className="dashboard-ledger-stack dashboard-ledger-primary">
      <section className="ed-chart dashboard-cash-flow-card flex flex-col dashboard-ledger-main"><div className="flex shrink-0 flex-col justify-between gap-3 lg:flex-row lg:items-center"><div><p className="ed-kicker" tabIndex={0} title={p.cashFlowGranularity === 'day' ? 'Daily income and expense transactions' : 'Monthly income and expense transactions'}>Cash flow Â· {p.rangeError ? 'Range unavailable' : p.rangeLoading ? 'Updating range...' : p.selectedPeriod}</p></div><div className="flex min-w-0 flex-wrap items-center gap-2 lg:justify-end">{cashFlowModes.length > 1 && <LiquidGlassSwitcher activeKey={activeCashFlowMode} label="Cash flow analysis modes" className="liquid-switcher--compact min-w-0 flex-1 lg:flex-none">{cashFlowModes.map(mode => <button key={mode.key} type="button" {...liquidGlassItemProps(mode.key, activeCashFlowMode === mode.key, 'min-h-8 flex-1 justify-center px-2.5 text-center text-[11px] font-semibold sm:px-3')} aria-pressed={activeCashFlowMode === mode.key} onClick={() => setCashFlowMode(mode.key as typeof cashFlowMode)}>{mode.label}</button>)}</LiquidGlassSwitcher>}{activeCashFlowMode === 'flow' && <Link className="ed-link shrink-0 text-xs" aria-disabled={Boolean(p.rangeLoading || p.rangeError)} tabIndex={p.rangeLoading || p.rangeError ? -1 : undefined} onClick={event => { if (p.rangeLoading || p.rangeError) event.preventDefault() }} to={buildReportPath({ from: p.rangeStart, to: p.rangeEnd })}>Open report <ChevronRight className="h-4 w-4" /></Link>}</div></div>
        {activeCashFlowMode === 'flow' ? <div className="dashboard-cash-flow-body flex min-h-0 flex-1 flex-col">
        {(() => { const options: [string, number | 'month' | 'year'][] = [['7 days',7],['30 days',30],['This month','month'],['This year','year']]; const active = options.find(([, value]) => p.matchesQuickRange(value)); const activeKey = String(active?.[1] ?? ''); return <LiquidGlassSwitcher activeKey={activeKey} label="Quick date ranges" className="liquid-switcher--compact mt-4 shrink-0 self-start">{options.map(([label,value]) => <button key={label} type="button" {...liquidGlassItemProps(String(value), activeKey === String(value))} aria-pressed={p.matchesQuickRange(value)} onPointerDown={event => { if (event.isPrimary && event.pointerType !== 'mouse') p.setQuickRange(value) }} onClick={() => p.setQuickRange(value)}>{label}</button>)}</LiquidGlassSwitcher> })()}
        <div className="cash-flow-overview mt-3 shrink-0">
          <div className="cash-flow-date-range" aria-label="Cash flow date range">
            <label className="cash-flow-date-field">
              <span className="cash-flow-date-label">From</span>
              <span className="cash-flow-date-value" aria-hidden="true">{p.rangeStart.split('-').reverse().join('-')}</span>
              <DateInput aria-label="From date" type="date" value={p.rangeStart} max={p.rangeEnd} onChange={e => p.setRangeStart(e.target.value)} />
            </label>
            <label className="cash-flow-date-field">
              <span className="cash-flow-date-label">To</span>
              <span className="cash-flow-date-value" aria-hidden="true">{p.rangeEnd.split('-').reverse().join('-')}</span>
              <DateInput aria-label="To date" type="date" value={p.rangeEnd} min={p.rangeStart} max={toIndiaDateInputValue()} onChange={e => p.setRangeEnd(e.target.value)} />
            </label>
          </div>
          <div className="cash-flow-summary" aria-label="Cash flow totals for selected dates">
            <div className="cash-flow-summary-item cash-flow-summary-income"><span>Income</span><strong>{p.rangeError ? 'Unavailable' : p.rangeLoading && !p.loadedRange ? 'Updating...' : p.privacyMode ? 'â€¢â€¢â€¢â€¢' : <AnimatedNumber duration={750} value={Number(rangeIncome)} format={(_motionAmount) => money(_motionAmount)} />}</strong></div>
            <div className="cash-flow-summary-item cash-flow-summary-expenses"><span>Expenses</span><strong>{p.rangeError ? 'Unavailable' : p.rangeLoading && !p.loadedRange ? 'Updating...' : p.privacyMode ? 'â€¢â€¢â€¢â€¢' : <AnimatedNumber duration={750} value={Number(rangeExpenses)} format={(_motionAmount) => money(_motionAmount)} />}</strong></div>
            <div className={`cash-flow-summary-item cash-flow-summary-net ${rangeIncome - rangeExpenses < 0 ? 'is-negative' : 'is-positive'}`}><span>Net flow</span><strong>{p.rangeError ? 'Unavailable' : p.rangeLoading && !p.loadedRange ? 'Updating...' : p.privacyMode ? 'â€¢â€¢â€¢â€¢' : <AnimatedNumber duration={750} value={Number(rangeIncome - rangeExpenses)} format={(_motionAmount) => money(_motionAmount)} />}</strong></div>
          </div>
        </div>
<RangeStatus updating={p.rangeLoading} error={p.rangeError} start={p.loadedRange?.start} end={p.loadedRange?.end} onRetry={p.retryRange} />
{!p.rangeError && <CompactFlow buckets={cashBars} hidden={p.privacyMode} />}
{!p.rangeError && p.loadedRange && <div className="cash-flow-table-scroll dashboard-card-scroll mt-3 max-h-64 overflow-y-auto overscroll-auto rounded-xl border border-[var(--line)]"><table className="cash-flow-table w-full min-w-0 table-fixed text-left text-[10px] sm:text-xs"><colgroup><col style={{width:"23%"}}/><col style={{width:"23%"}}/><col style={{width:"28%"}}/><col style={{width:"26%"}}/></colgroup><thead className="cash-flow-table-head sticky top-0 text-[10px] uppercase tracking-wide"><tr><th className="px-3 py-2">Period</th><th className="px-3 py-2 text-right">Income</th><th className="px-3 py-2 text-right">Expenses</th><th className="px-3 py-2 text-right">Net</th></tr></thead><tbody className="divide-y divide-[var(--line)]">{cashBars.map((bucket, index) => <tr key={`${bucket.start}-${index}`}><td className="px-3 py-2 font-medium" title={bucketDescription(bucket)}>{formatBucketLabel(bucket)}</td><td className="px-3 py-2 text-right text-emerald-700">{p.privacyMode ? 'â€¢â€¢â€¢â€¢' : <AnimatedNumber duration={750} value={Number(bucket.income)} format={(_motionAmount) => money(_motionAmount)} />}</td><td className="px-3 py-2 text-right text-rose-600">{p.privacyMode ? 'â€¢â€¢â€¢â€¢' : <AnimatedNumber duration={750} value={Number(bucket.expense)} format={(_motionAmount) => money(_motionAmount)} />}</td><td className="px-3 py-2 text-right font-semibold">{p.privacyMode ? 'â€¢â€¢â€¢â€¢' : <AnimatedNumber duration={750} value={Number(bucket.income - bucket.expense)} format={(_motionAmount) => money(_motionAmount)} />}</td></tr>)}{cashBars.length === 0 && <tr><td colSpan={4} className="px-3 py-5 text-center opacity-60">No cash flow for this date range.</td></tr>}</tbody></table></div>}</div> : activeCashFlowMode === 'budget' ? <div className="dashboard-cash-flow-body mt-3 min-h-0 flex-1"><Link to="/budgets" className="block rounded-xl border border-[var(--line)] bg-[var(--surface)]/45 p-3 transition-colors hover:bg-[var(--surface)]/70"><div className="flex flex-wrap items-end justify-between gap-2"><div><p className="text-[10px] font-semibold uppercase tracking-wide opacity-60">Month-to-date category spend</p><p className="mt-1 text-xl font-bold">{<AnimatedNumber duration={750} value={Number(budgetSpent)} format={(_motionAmount) => money(_motionAmount)} />} <span className="text-xs font-medium opacity-65">of {<AnimatedNumber duration={750} value={Number(budgetAvailable)} format={(_motionAmount) => money(_motionAmount)} />} available Â· includes rollover</span></p></div><span className="ed-link shrink-0 text-xs">Open budgets <ChevronRight className="inline h-4 w-4" /></span></div><div className="mt-2 flex items-center justify-between gap-2 border-t border-[var(--line)] pt-2 text-xs"><span className="font-semibold">Projected Month-End Pace <span className="font-normal opacity-60">Â· estimate</span></span><strong>{<AnimatedNumber duration={750} value={Number(budgetProjectedMonthEnd)} format={(_motionAmount) => money(_motionAmount)} />}</strong></div></Link><div className="mt-2 space-y-2">{topBudgetRows.map(row => <Link key={row.categoryId} to="/budgets" className="block rounded-lg px-2 py-1.5 transition-colors hover:bg-[var(--surface)]/45"><div className="flex items-center justify-between gap-3 text-xs"><span className="min-w-0 truncate font-medium">{row.categoryName}</span><span className="shrink-0 opacity-70">{<AnimatedNumber duration={750} value={Number(row.spent)} format={(_motionAmount) => money(_motionAmount)} />} / {<AnimatedNumber duration={750} value={Number(row.available)} format={(_motionAmount) => money(_motionAmount)} />} Â· {<AnimatedNumber duration={750} value={Number(row.utilizationPercent)} format={(_motionAmount) => _motionAmount.toFixed(0)} />}%</span></div><div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[var(--line)]"><div className="h-full rounded-full bg-[var(--brand-primary)]" style={{ width: `${Math.max(0, Math.min(100, row.utilizationPercent))}%` }} /></div><p className="mt-0.5 text-[10px] opacity-55">{<AnimatedNumber duration={750} value={Number(row.remaining)} format={(_motionAmount) => money(_motionAmount)} />} remaining{row.carryover > 0 ? ` Â· ${money(row.carryover)} rollover carryover` : ''}</p></Link>)}</div></div> : <SavingsPacePanel goals={savingsGoalRows} required={requiredSavingsPace} capacity={savingsCapacity} privacyMode={p.privacyMode}/>}
      </section>

      <section className={`${group} dashboard-fixed-list-card flex flex-col overflow-hidden dashboard-ledger-main`}><div className="flex shrink-0 flex-col justify-between gap-3 sm:flex-row sm:items-center"><div><p className="ed-kicker" tabIndex={0} title="Latest recorded transactions">Recent activity</p></div><div className="flex items-center gap-2">{shownFeeTotal > 0 && <span className="rounded-full bg-amber-500/10 px-2.5 py-1 text-[10px] font-semibold text-amber-700">Fees {<AnimatedNumber value={Number(shownFeeTotal)} format={(_motionAmount) => money(_motionAmount, 2)} />}</span>}<Link to="/ledger" className="ed-link">Open ledger <ChevronRight className="h-4 w-4"/></Link></div></div>
        <LiquidGlassSwitcher activeKey={p.transactionTab} label="Transaction filters" className="liquid-switcher--compact mt-4 shrink-0 self-start">{[['all','All'],['income','Income'],['expense','Expenses'],['transfer','Transfers']].map(([key,label])=><button type="button" {...liquidGlassItemProps(key, p.transactionTab===key)} role="tab" aria-selected={p.transactionTab===key} key={key} onClick={()=>p.setTransactionTab(key)}>{label}</button>)}</LiquidGlassSwitcher>
        <div className="mt-3 max-h-64 divide-y overflow-y-auto overscroll-auto pr-1 ed-divider dashboard-card-scroll">{p.shownTransactions.map((tx:any)=>{const typeParam = encodeURIComponent(tx.type); const contactHref = tx.contact_id ? `/ledger?contact_id=${encodeURIComponent(tx.contact_id)}&type=${typeParam}` : tx.tagged_profile_id ? `/ledger?profile_id=${encodeURIComponent(tx.tagged_profile_id)}&type=${typeParam}` : null; const categoryHref = tx.category_id ? `/ledger?category_id=${encodeURIComponent(tx.category_id)}&type=${typeParam}` : null; return <div key={tx.id} className="ed-transaction"><span className={`ed-transaction-icon ${tx.type}`} aria-hidden="true">{tx.type==='income'?<ArrowDownLeft className="h-4 w-4"/>:tx.type==='expense'?<ArrowUpRight className="h-4 w-4"/>:<ArrowRightLeft className="h-4 w-4"/>}</span><span className="min-w-0 flex-1"><b className="block truncate">{tx.description || (tx.type==='transfer'?'Transfer':tx.type)}</b><small className="flex flex-wrap items-center gap-x-1">{formatIndiaDate(tx.created_at)}{contactHref && <><span>Â·</span><Link className="underline-offset-2 hover:underline" to={contactHref}>{tx.taggedName || 'Counterparty'}</Link></>}{categoryHref && <><span>Â·</span><Link className="underline-offset-2 hover:underline" to={categoryHref}>{tx.categoryName || 'Category'}</Link></>}</small></span><strong className={tx.type}>{tx.type==='expense'?'âˆ’':tx.type==='income'?'+':''}{<AnimatedNumber value={Number(Number(tx.amount))} format={(_motionAmount) => money(_motionAmount, 2)} />}</strong></div>})}{p.shownTransactions.length===0 && <div className="py-6 text-center text-sm opacity-60">No matching transactions found.</div>}</div>
        {p.filteredTransactions.length>5 && <button className="ed-show-more mt-3 shrink-0" onClick={()=>p.setShowMoreActivity(!p.showMoreActivity)}>{p.showMoreActivity?'Show fewer':'Show up to 25 recent entries'} <ChevronRight className={`h-4 w-4 ${p.showMoreActivity?'rotate-90':''}`}/></button>}
      </section>
      </div><div className="dashboard-ledger-stack dashboard-ledger-secondary">
      <div className="dashboard-accounts-slot relative min-h-0">
        <section className={`${group} dashboard-accounts-card flex flex-col overflow-hidden`}>
          <div className="flex shrink-0 items-center justify-between"><div><p className="ed-kicker" tabIndex={0} title="Accounts and credit lines available in this dashboard view">Accounts Â· {p.accounts.length}</p></div><Link to="/accounts" className="ed-icon-button" aria-label="Manage accounts"><ChevronRight className="h-4 w-4" /></Link></div>
          <LiquidGlassSwitcher activeKey={p.accountTab} label="Account filters" className="liquid-switcher--compact mt-4 shrink-0 self-start">{[['all','All'],['liquid','Liquid'],['credit','Credit & loans'],['chitti','Chittis']].map(([key,label]) => <button type="button" {...liquidGlassItemProps(key, p.accountTab===key)} role="tab" aria-selected={p.accountTab===key} key={key} onClick={() => p.setAccountTab(key)}>{label}</button>)}</LiquidGlassSwitcher>
          <div className="mt-3 max-h-[300px] divide-y overflow-y-auto overscroll-auto pr-1 ed-divider dashboard-card-scroll">{accountViewRows.map((acc: any) => {
            const diagnostic = accountInsightsById.get(acc.id)
            const isChitti = acc.type === 'chitti'
            const isOverLimit = Number(diagnostic?.sharedAvailableCredit ?? diagnostic?.availableCredit ?? 0) < 0
            const href = focusAccountHref(acc)
            const diagnostics = isChitti ? [] : [
              diagnostic?.isLiquid && diagnostic.showNotices && diagnostic.belowMinimum ? <span key="low" className="rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-amber-700">Low balance</span> : null,
              diagnostic?.isCredit && diagnostic.sharedCreditLimit > 0 ? <span key="util" className={`rounded-full px-1.5 py-0.5 text-[9px] font-semibold ${isOverLimit ? 'bg-rose-500/15 text-rose-600' : 'bg-[var(--surface)] opacity-75'}`}>{isOverLimit ? 'Over Limit Â· ' : ''}{<AnimatedNumber value={Number((diagnostic.sharedCreditUtilizationPercent ?? 0))} format={(_motionAmount) => _motionAmount.toFixed(0)} />}% combined</span> : null,
              diagnostic?.isCredit && diagnostic.creditLimitGroupId ? <span key="pool" className="rounded-full bg-[var(--brand-primary)]/10 px-1.5 py-0.5 text-[9px] font-semibold text-[var(--brand-primary)]">Shared Limit Â· {diagnostic.creditPoolName || 'Linked cards'}</span> : null,
              diagnostic?.isCredit && diagnostic.showNotices && diagnostic.daysUntilDue != null ? <span key="due" className="rounded-full bg-rose-500/10 px-1.5 py-0.5 text-[9px] font-semibold text-rose-600">Due in {diagnostic.daysUntilDue}d</span> : null,
              diagnostic?.isCredit && diagnostic.showNotices && diagnostic.daysUntilStatement != null ? <span key="stmt" className="rounded-full bg-sky-500/10 px-1.5 py-0.5 text-[9px] font-semibold text-sky-700">Stmt in {diagnostic.daysUntilStatement}d</span> : null,
            ].filter(Boolean)
            return <Link to={href} key={acc.id} className="ed-account"><span className="ed-account-mark">{['bank','cash','wallet'].includes(acc.type) ? <Wallet className="h-4 w-4"/> : <CreditCard className="h-4 w-4"/>}</span><span className="min-w-0 flex-1"><b className="block truncate">{acc.name}{p.jointAccountIds?.has(acc.id) && <span className="ml-1.5 inline-flex items-center gap-0.5 rounded-full bg-[var(--brand-primary)]/12 px-1.5 py-0.5 text-[8px] font-bold uppercase text-[var(--brand-primary)]"><Users className="h-2.5 w-2.5"/>Joint</span>}</b><small>{accountKinds[acc.type] || (isChitti ? 'Active Chitti Â· monthly installment' : 'Account')}</small>{diagnostics.length > 0 && <span className="mt-1 flex flex-wrap gap-1">{diagnostics}</span>}</span><strong className={Number(acc.balance) < 0 ? 'text-rose-500' : ''}>{<AnimatedNumber value={Number(Number(acc.balance))} format={(_motionAmount) => money(_motionAmount, 2)} />}</strong></Link>
          })}{accountViewRows.length===0 && <div className="py-6 text-center text-sm opacity-60">No entries in this view.</div>}</div>
        </section>
      </div>
      <section className="ed-panel dashboard-fixed-list-card flex flex-col overflow-hidden rounded-[1.35rem] border p-5 sm:p-6 dashboard-ledger-side"><div className="flex shrink-0 items-start justify-between gap-2"><div><p className="ed-kicker" tabIndex={0} title="Accepted, unsettled positions">Counterparty exposure</p></div><div className="flex shrink-0 flex-col items-end gap-1.5"><Link to="/debts" className="ed-link">Debts &amp; IOUs <ChevronRight className="h-4 w-4"/></Link>{Number(insights?.pendingApprovalCount || 0) > 0 && <Link to="/notifications" className="rounded-full bg-rose-500/10 px-2 py-1 text-[9px] font-bold text-rose-600">{insights.pendingApprovalCount} Pending Approvals â†’</Link>}</div></div>
        <div className="mt-3 grid shrink-0 grid-cols-2 gap-2"><div className="rounded-xl border border-emerald-500/15 bg-emerald-500/5 px-3 py-2"><span className="block text-[9px] font-semibold uppercase tracking-wide opacity-60">Owed to You</span><strong className="mt-0.5 block text-sm text-emerald-700">{<AnimatedNumber value={Number(Number(insights?.receivableTotal || 0))} format={(_motionAmount) => money(_motionAmount)} />}</strong></div><div className="rounded-xl border border-rose-500/15 bg-rose-500/5 px-3 py-2"><span className="block text-[9px] font-semibold uppercase tracking-wide opacity-60">You Owe</span><strong className="mt-0.5 block text-sm text-rose-600">{<AnimatedNumber value={Number(Number(insights?.payableTotal || 0))} format={(_motionAmount) => money(_motionAmount)} />}</strong></div></div>
        <LiquidGlassSwitcher activeKey={exposureFilter} label="Counterparty exposure filters" className="liquid-switcher--compact mt-3 w-full shrink-0">{[['all','All'],['receivable','Owed to You'],['payable','You Owe']].map(([key,label])=><button key={key} type="button" {...liquidGlassItemProps(key, exposureFilter===key, 'min-h-8 flex-1 justify-center px-1.5 text-center text-[10px] font-semibold')} aria-pressed={exposureFilter===key} onClick={()=>setExposureFilter(key as typeof exposureFilter)}>{label}</button>)}</LiquidGlassSwitcher>
        <div className="dashboard-card-scroll mt-2 max-h-56 divide-y overflow-y-auto overscroll-auto pr-1 ed-divider">{counterparties.map((party:any)=><div key={`${party.kind}-${party.id}`} className="flex min-h-[50px] items-center gap-2 py-2"><span className="min-w-0 flex-1"><b className="block truncate text-xs">{party.label}</b><small className="mt-0.5 block text-[9px] text-[var(--muted)]">{exposureFilter === 'receivable' ? 'Owed to you' : exposureFilter === 'payable' ? 'You owe' : 'Net exposure'} Â· {party.obligationCount} active obligation{party.obligationCount===1?'':'s'}</small></span><strong className={`shrink-0 text-xs ${party.displayedBalance >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>{party.displayedBalance >= 0 ? '+' : 'âˆ’'}{<AnimatedNumber value={Number(Math.abs(Number(party.displayedBalance || 0)))} format={(_motionAmount) => money(_motionAmount)} />}</strong><Link to="/debts" className="shrink-0 rounded-lg border border-[var(--line)] px-2 py-1 text-[9px] font-semibold hover:bg-[var(--surface)]">View</Link></div>)}{counterparties.length===0 && <div className="py-5 text-center text-xs text-[var(--muted)]">No unsettled counterparties in this view.</div>}</div>
      </section>
      </div>
      <section className={`${group} dashboard-fixed-list-card dashboard-schedules-card flex flex-col overflow-hidden md:col-span-12`}><div className="flex shrink-0 items-center justify-between"><div><p className="ed-kicker">Schedules</p><p className="mt-1 text-sm opacity-65">EMIs &amp; Chittis Â· {<AnimatedNumber value={Number(p.upcomingOutflow)} format={(_motionAmount) => money(_motionAmount)} />} / month</p></div><Link to="/calendar" className="ed-link">Calendar <ChevronRight className="h-4 w-4"/></Link></div>
        <div className="ed-commitment-summary mt-4 grid shrink-0 grid-cols-2 gap-2"><div><span>EMIs</span><strong>{<AnimatedNumber value={Number(p.emiOutflow)} format={(_motionAmount) => money(_motionAmount)} />}</strong></div><div><span>Chittis</span><strong>{<AnimatedNumber value={Number(p.chittiOutflow)} format={(_motionAmount) => money(_motionAmount)} />}</strong></div><div className="col-span-2"><span>Share of liquid balance</span><strong>{p.obligationBurden === null ? 'Add a liquid account to compare' : `${p.obligationBurden.toFixed(1)}%`}</strong></div></div>
        <p className="schedule-preview-count">Showing {Math.min(8, scheduleRows.length)} of {scheduleRows.length} active schedules</p>
        <div className="dashboard-schedule-list dashboard-card-scroll" aria-label="Active schedule previews">{scheduleRows.slice(0,8).map((item:any)=>{const occurrence = nextOccurrenceFor(item.id);return <article className="dashboard-schedule-entry" key={item.scheduleType+'-'+item.id}>
          <div className="schedule-entry-heading"><div className="min-w-0"><span className="schedule-entry-type">{item.scheduleType}</span><h3>{item.name || item.scheduleType}</h3></div><div className="schedule-entry-amount"><strong><AnimatedNumber value={Number(item.installment)} format={amount => money(amount)} /></strong><span>/ month</span></div></div>
          <div className="schedule-entry-progress"><span>Paid <b>{item.paid}{item.duration == null ? '' : ' / '+item.duration}</b></span><span>{item.remaining == null ? 'Open-ended' : item.remaining+' installments left'}</span></div>
          {item.duration > 0 && <div className="schedule-entry-track" role="progressbar" aria-label="Installments paid" aria-valuemin={0} aria-valuemax={item.duration} aria-valuenow={Math.min(item.duration, item.paid)}><i style={{width:Math.min(100, Math.max(0, item.paid/item.duration*100))+'%'}} /></div>}
          {item.remaining != null && <p className="schedule-entry-estimate">Estimated remaining <strong><AnimatedNumber value={Number(item.remaining * item.installment)} format={amount=>money(amount)} /></strong></p>}
          {item.isChitti && <div className="schedule-entry-chitti"><span>{Number(item.payout_received || 0) > 0 || item.received_month_number ? 'Prized / Payout Received' : 'Non-Prized'}</span><span>Paid contributions <strong><AnimatedNumber value={Number(item.paid*item.installment)} format={amount=>money(amount)} /></strong></span></div>}
          <div className="schedule-entry-next"><span>{occurrence ? <>Next {formatIndiaDate(occurrence.dueDate)} Â· {occurrence.status === 'UNCONFIRMED' ? 'Unconfirmed' : 'Scheduled'}</> : 'No upcoming dated occurrence'}</span><Link to={item.href}>{item.isChitti ? 'Chitti' : 'Calendar'} <ChevronRight className="h-3 w-3" /></Link></div>
        </article>})}{!scheduleRows.length && <div className="py-6 text-center text-sm opacity-60">No active recurring schedules.</div>}</div>
      </section></div>
    </div>}
    <ExpandableDashboardAnalysis rangeError={p.rangeError} onRetry={p.retryRange} updating={p.rangeLoading} transactions={chartTransactions} buckets={chartCashBars} rangeStart={p.rangeStart} rangeEnd={p.rangeEnd} privacyMode={p.privacyMode} />
  </div></MotionEntryContext.Provider>
}


// Keep frame-by-frame hero updates out of the dashboard's lists and charts.
function HouseholdSnapshot({ aggregateCreditUtilization, availableCreditTotal, balanceDistributionTotal, creditOutstandingTotal, grossScopeLiquid, insights, isMy360, jointAccounts, liquidShare, money, motionEntry, netWorthView, p, reservedVaultFunds, scopeComposition, scopeCreditDebt, scopeLiquid, scopeNetWorth, scopeP2PDebt, scopedCreditRows, setNetWorthView }: any) {
const animatedNetWorth = useCountUpValue(scopeNetWorth, motionEntry)
const animatedSpendableCash = useCountUpValue(scopeLiquid, motionEntry)
const animatedReservedFunds = useCountUpValue(reservedVaultFunds, motionEntry)
const animatedCreditDebt = useCountUpValue(scopeCreditDebt, motionEntry)
const animatedP2PDebt = useCountUpValue(scopeP2PDebt, motionEntry)
const animatedGrossLiquid = useCountUpValue(grossScopeLiquid, motionEntry)
const animatedTotalDebt = animatedCreditDebt + animatedP2PDebt
const animatedCompositionTotal = animatedSpendableCash + animatedReservedFunds + animatedTotalDebt
const animatedLiquidShare = animatedGrossLiquid + animatedTotalDebt > 0
    ? animatedGrossLiquid / (animatedGrossLiquid + animatedTotalDebt) * 100
    : 0
  return <section className={`ed-networth dashboard-executive dashboard-hero-card flex min-h-0 flex-col md:col-span-6 ${!isMy360 ? 'dashboard-bank-snapshot' : ''}`}>
        <div className="flex shrink-0 items-start justify-between gap-3"><div><p className="ed-kicker" tabIndex={0} title={isMy360 ? 'Personal accounts, with joint balances shown separately' : 'All accounts visible to you, plus your P2P payables'}>{isMy360 ? 'My 360 Â· personal net worth' : 'Bank View Â· household snapshot'}</p></div><button type="button" onClick={() => p.setPrivacyMode(!p.privacyMode)} className="ed-icon-button" aria-label={p.privacyMode ? 'Show balances' : 'Hide balances'}>{p.privacyMode ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}</button></div>
        <div className="ed-total mt-5">{p.privacyMode ? 'â€¢â€¢â€¢â€¢' : money(animatedNetWorth, 2)}</div>
        <div className="mt-4 grid grid-cols-2 gap-3">
          <div className="dashboard-executive-surface rounded-xl border border-emerald-500/15 bg-emerald-500/5 p-3"><p className="text-[10px] font-semibold uppercase tracking-wide opacity-60">Spendable liquidity</p><p className="dashboard-currency-value mt-1 text-base font-bold text-emerald-700">{p.privacyMode ? 'â€¢â€¢â€¢â€¢' : money(animatedSpendableCash, 2)}</p></div>
          <div className="dashboard-executive-surface rounded-xl border border-rose-500/15 bg-rose-500/5 p-3"><p className="text-[10px] font-semibold uppercase tracking-wide opacity-60">Total debt</p><p className="dashboard-currency-value mt-1 text-base font-bold text-rose-600">{p.privacyMode ? 'â€¢â€¢â€¢â€¢' : money(animatedTotalDebt, 2)}</p></div>
        </div>
        <div className="dashboard-balance-bar mt-3" role="group" aria-label="Liquid assets compared with liabilities; hover or focus a segment for its percentage">
          <i tabIndex={0} aria-label={`Liquid assets: ${balanceDistributionTotal ? `${liquidShare.toFixed(0)}%` : 'no data'}`} title={`Liquid assets: ${balanceDistributionTotal ? `${liquidShare.toFixed(0)}%` : 'No data'}`} className="dashboard-balance-bar__liquid" style={{ width: `${animatedLiquidShare}%` }} />
          <i tabIndex={0} aria-label={`Liabilities: ${balanceDistributionTotal ? `${(100 - liquidShare).toFixed(0)}%` : 'no data'}`} title={`Liabilities: ${balanceDistributionTotal ? `${(100 - liquidShare).toFixed(0)}%` : 'No data'}`} className="dashboard-balance-bar__debt" style={{ width: `${100 - animatedLiquidShare}%` }} />
        </div>
        <div className="dashboard-personal-details">{isMy360 && <div className="dashboard-executive-surface mt-3 rounded-xl border border-[var(--line)] bg-[var(--surface)]/40 p-3"><div className="flex items-center justify-between gap-2"><span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide opacity-65"><ShieldCheck className="h-3.5 w-3.5" />Credit utilization</span><strong className={aggregateCreditUtilization != null && aggregateCreditUtilization > 100 ? 'text-rose-600' : ''}>{aggregateCreditUtilization == null ? 'No credit lines' : `${aggregateCreditUtilization.toFixed(1)}%`}</strong></div>{aggregateCreditUtilization != null && <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--line)]"><i className={`block h-full ${aggregateCreditUtilization > 100 ? 'bg-rose-500' : 'bg-[var(--brand-primary)]'}`} style={{ width: `${Math.min(100, aggregateCreditUtilization)}%` }} /></div>}<p className="dashboard-currency-value mt-1 text-[10px] opacity-60">{<AnimatedNumber value={Number(creditOutstandingTotal)} format={(_motionAmount) => money(_motionAmount)} />} used Â· {<AnimatedNumber value={Number(availableCreditTotal)} format={(_motionAmount) => money(_motionAmount)} />} available{aggregateCreditUtilization != null && aggregateCreditUtilization > 100 ? ' Â· Over Limit' : ''}</p></div>}
        {isMy360 && jointAccounts.length > 0 && <div className="mt-3"><p className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide opacity-60"><Users className="h-3.5 w-3.5" />Joint accounts Â· shown separately</p><div className="space-y-1">{jointAccounts.slice(0, 3).map((account: any) => <div key={account.id} className="dashboard-executive-surface flex items-center justify-between gap-2 rounded-lg bg-[var(--surface)]/45 px-2.5 py-1.5 text-xs"><span className="min-w-0 truncate font-medium">{account.name}<span className="ml-1.5 rounded-full bg-[var(--brand-primary)]/10 px-1.5 py-0.5 text-[8px] font-bold text-[var(--brand-primary)]">Joint</span></span><strong className={Number(account.balance) < 0 ? 'dashboard-currency-value shrink-0 text-rose-500' : 'dashboard-currency-value shrink-0'}>{<AnimatedNumber value={Number(Number(account.balance))} format={(_motionAmount) => money(_motionAmount, 2)} />}</strong></div>)}</div></div>}
        </div><LiquidGlassSwitcher activeKey={netWorthView} label="Net worth details" className="liquid-switcher--compact mt-3 w-full">
          <button type="button" {...liquidGlassItemProps('composition', netWorthView === 'composition', 'min-h-9 flex-1 justify-center px-3 text-center text-xs font-semibold')} aria-pressed={netWorthView === 'composition'} onClick={() => setNetWorthView('composition')}>Composition</button>
          <button type="button" {...liquidGlassItemProps('runway', netWorthView === 'runway', 'min-h-9 flex-1 justify-center px-3 text-center text-xs font-semibold')} aria-pressed={netWorthView === 'runway'} onClick={() => setNetWorthView('runway')}>Runway &amp; Credit</button>
        </LiquidGlassSwitcher>
        {netWorthView === 'composition' ? <div className="dashboard-composition-wrap"><div className="ed-composition" role="group" aria-label="Balance composition; hover or focus a segment for its amount">{balanceDistributionTotal > 0 ? scopeComposition.map((x: any, index: number) => { const value = [animatedSpendableCash, animatedReservedFunds, animatedCreditDebt, animatedP2PDebt][index]; const width = animatedCompositionTotal > 0 ? value / animatedCompositionTotal * 100 : 0; return <i key={x.label} tabIndex={0} aria-label={`${x.label}: ${p.privacyMode ? 'Hidden' : money(x.value)}`} title={`${x.label}: ${p.privacyMode ? 'Hidden' : money(x.value)}`} style={{ width: `${width}%`, background: x.color }} /> }) : <i style={{ width: '100%' }} />}</div><div className="dashboard-composition-legend" aria-label="Composition bar key">{scopeComposition.map((item: any) => <span key={item.label} title={`${item.label}: ${p.privacyMode ? 'Hidden' : money(item.value)}`}><i style={{ background: item.color }} />{item.label}</span>)}</div></div> : <div className="grid min-h-[70px] grid-cols-2 gap-3 py-2">
          <div><p className="flex items-center gap-1.5 text-[11px] opacity-65"><Gauge className="h-3.5 w-3.5" />Commitment-adjusted runway</p><p className="mt-1 text-lg font-semibold">{p.privacyMode ? 'â€¢â€¢â€¢â€¢' : insights?.commitmentAdjustedRunwayDays == null ? 'â€”' : `${insights.commitmentAdjustedRunwayDays.toFixed(0)} days`}</p><span className="text-[10px] opacity-60">{insights?.reserveMonths == null ? 'Reserve: â€”' : `Unadjusted reserve Â· ${insights.reserveMonths.toFixed(1)} months`}</span></div>
          <div><p className="flex items-center gap-1.5 text-[11px] opacity-65"><ShieldCheck className="h-3.5 w-3.5" />Credit line utilization</p><p className="mt-1 text-lg font-semibold">{scopedCreditRows.length === 0 || aggregateCreditUtilization == null ? 'â€”' : p.privacyMode ? 'â€¢â€¢â€¢' : `${aggregateCreditUtilization.toFixed(1)}%`}</p><span className="text-[10px] opacity-60">{scopedCreditRows.length === 0 ? 'No credit accounts' : `${money(p.privacyMode ? 0 : availableCreditTotal)} available headroom`}</span></div>
        </div>}
        <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('rr:transaction-draft', { detail: { type: 'transfer' } }))} className="ed-action dashboard-move-money-action mt-3 min-h-11 shrink-0 pb-1"><ArrowRightLeft className="h-4 w-4" /> Move money <ChevronRight className="ml-auto h-4 w-4" /></button>
      </section>
}

type PaceGoal={id:string;name:string;progressPercent:number;targetGap:number;targetDate:string|null;requiredMonthlyContribution:number|null}
function SavingsPacePanel(props:{goals:PaceGoal[];required:number;capacity:number;privacyMode:boolean}) {
  const ownerId=usePageOwnerId()
  return <VaultBalanceVisibilityProvider ownerId={ownerId}><SavingsPaceContent {...props}/></VaultBalanceVisibilityProvider>
}
function SavingsPaceContent({goals,required,capacity,privacyMode}:{goals:PaceGoal[];required:number;capacity:number;privacyMode:boolean}) {
  const visibility=useVaultBalanceVisibility()!, shown=visibility.revealed && !privacyMode
  const money=(value:number)=>shown?<AnimatedNumber value={value} duration={750} format={formatINR}/>:<span aria-label="Savings value hidden">{'â€¢â€¢â€¢â€¢'}</span>
  return <div className="dashboard-cash-flow-body mt-3 min-h-0 flex-1"><div className="mb-2 rounded-xl border border-[var(--line)] bg-[var(--surface)]/45 p-3"><div className="flex flex-wrap items-end justify-between gap-2"><Link to="/vaults"><p className="text-[10px] font-semibold uppercase tracking-wide opacity-60">Required monthly goal pace</p><p className="mt-1 text-xl font-bold">{money(required)}</p></Link><button type="button" disabled={visibility.busy || privacyMode} onClick={()=>visibility.revealed?visibility.hide():void visibility.reveal()} className="surface-button rounded-xl p-2" aria-label={visibility.revealed?'Hide savings progress':'Reveal savings progress'}>{visibility.revealed?<EyeOff size={16}/>:<Eye size={16}/>}</button></div>{shown && <p className="mt-2 text-xs font-semibold">{capacity>=required?'Within recent savings capacity':'Above recent savings capacity'}</p>}<p className="mt-1 text-[10px] opacity-60">Recent eligible personal net savings: {privacyMode?'â€¢â€¢â€¢â€¢':formatINR(capacity)} / month. Target pace estimate; actual vault transfers fund savings.</p><VaultBalanceStatus/></div><div className="space-y-2">{goals.slice(0,4).map(goal=><Link key={goal.id} to={`/vaults/${goal.id}`} className="block rounded-lg px-2 py-1.5 transition-colors hover:bg-[var(--surface)]/45"><div className="flex items-center justify-between gap-3 text-xs"><span className="min-w-0 truncate font-semibold">{goal.name}</span><span className="shrink-0 opacity-70">{shown?`${goal.progressPercent.toFixed(0)}%`:'Progress hidden'} &middot; {money(goal.targetGap)} to target</span></div><div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[var(--line)]" aria-hidden="true"><div className="h-full rounded-full bg-[var(--brand-primary)] transition-[width] duration-700" style={{width:shown?`${Math.max(0,Math.min(100,goal.progressPercent))}%`:'0%'}}/></div><p className="mt-0.5 text-[10px] opacity-55">{goal.requiredMonthlyContribution===null?'No target date set':<>{money(goal.requiredMonthlyContribution)} / month required{goal.targetDate?` to ${formatIndiaDate(goal.targetDate)}`:''}</>}</p></Link>)}</div></div>
}
