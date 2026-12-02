import DateInput from '../ui/DateInput'
import { memo, useMemo } from 'react'
import {
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Filler,
  Legend,
  LinearScale,
  LineElement,
  PointElement,
  RadialLinearScale,
  Tooltip,
  type ChartData,
  type ChartOptions,
} from 'chart.js'
import { Bar as NativeBar, Line as NativeLine, Radar as NativeRadar } from 'react-chartjs-2'
import { chartEntranceMotion, equalChartMotionProps } from '../../lib/chartMotion'
import { prefersReducedMotion } from '../../lib/motion'
import AnimatedNumber from '../motion/AnimatedNumber'
import { useTheme } from '../ThemeProvider'
import { formatINR } from '../../lib/formatCurrency'
import type { CashFlowBucket } from '../../lib/dashboardCashFlow'
import { dashboardVisualModel } from '../../lib/dashboardVisualModel'
import { VisualCard as Card, CompositionChart, SegmentedGauge, ExactValues, EmptyVisual, HiddenVisual, RangeStatus } from '../visuals/VisualPrimitives'
import { Link } from 'react-router-dom'
import { buildReportPath } from '../../lib/reportNavigation'
import { formatIndiaDate } from '../../lib/financeDate'
import { VISUAL_TONES } from '../visuals/visualPalette'
import './visual-intelligence.css'

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, BarElement, RadialLinearScale, Tooltip, Legend, Filler, chartEntranceMotion)
const Bar = memo(NativeBar, equalChartMotionProps)
const Line = memo(NativeLine, equalChartMotionProps)
const Radar = memo(NativeRadar, equalChartMotionProps)
ChartJS.defaults.font.family = "'DM Sans', sans-serif"

type Transaction = {
  amount?: number | string | null
  fee_amount?: number | string | null
  from_account_id?: string | null
  to_account_id?: string | null
  description?: string | null
  categoryName?: string | null
  counterpartyName?: string | null
  created_at?: string | null
}

type Account = { id?: string; name?: string; type?: string; account_type?: string; balance?: number | string }
type Vault = { name?: string; current_balance?: number | string; target_amount?: number | string | null }
type Budget = { categoryName?: string; spent?: number; available?: number; utilizationPercent?: number }

type Props = {
  transactions: Transaction[]
  cashFlowBuckets: CashFlowBucket[]
  accounts: Account[]
  vaults: Vault[]
  budgets: Budget[]
  liquidBalance: number
  p2pPayable: number
  privacyMode: boolean
  rangeStart: string
  rangeEnd: string
  ownerId?: string
  updating?: boolean
  rangeError?: string | null
  onRetry?: () => void
  dataRangeStart?: string
  dataRangeEnd?: string
  setRangeStart: (value: string) => void
  setRangeEnd: (value: string) => void
}

const animConfig = { duration: 750, easing: 'easeOutQuart' as const }

function mixHex(color: string, target: string, amount: number) {
  const parse = (value: string) => {
    const match = value.match(/^#([\da-f]{3}|[\da-f]{6})$/i)
    if (!match) return null
    const raw = match[1].length === 3 ? [...match[1]].map(char => char + char).join('') : match[1]
    return [0, 2, 4].map(index => Number.parseInt(raw.slice(index, index + 2), 16))
  }
  const from = parse(color)
  const to = parse(target)
  if (!from || !to) return color
  const channels = from.map((value, index) => Math.round(value + (to[index] - value) * amount))
  return `#${channels.map(value => value.toString(16).padStart(2, '0')).join('')}`
}

function rgba(color: string, alpha: number) {
  const match = color.match(/^#([\da-f]{3}|[\da-f]{6})$/i)
  if (!match) return color
  const raw = match[1].length === 3 ? [...match[1]].map(char => char + char).join('') : match[1]
  const [red, green, blue] = [0, 2, 4].map(index => Number.parseInt(raw.slice(index, index + 2), 16))
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`
}

function chartGradient(context: any, color: string) {
  const { chart } = context
  const { ctx, chartArea } = chart
  if (!chartArea) return rgba(color, 0.2)
  const gradient = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom)
  gradient.addColorStop(0, rgba(color, 0.3))
  gradient.addColorStop(1, rgba(color, 0.015))
  return gradient
}

function barGradient(context: any, color: string) {
  const { chart } = context
  const { ctx, chartArea } = chart
  if (!chartArea) return rgba(color, 0.72)
  const gradient = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom)
  gradient.addColorStop(0, rgba(color, 0.82))
  gradient.addColorStop(1, rgba(color, 0.58))
  return gradient
}

function colors(_theme?: string) {
  const style = getComputedStyle(document.documentElement)
  const read = (token: string, fallback: string) => style.getPropertyValue(token).trim() || fallback
  const brand = read('--brand-primary', '#cc785c')
  const tint = (amount: number) => mixHex(brand, '#ffffff', amount)
  const shade = (amount: number) => mixHex(brand, '#000000', amount)
  const tones = {
    dark: shade(0.48),
    darkMid: shade(0.34),
    midDark: shade(0.19),
    mid: brand,
    midLight: tint(0.18),
    lightMid: tint(0.36),
    light: tint(0.54),
    lightest: tint(0.72),
  }
  const shades = Object.values(tones)
  return {
    ink: brand, income: tones.midDark, outflow: tones.dark, tones, shades,
    muted: read('--muted', '#8b92a5'), border: read('--line', 'rgba(139,146,165,.25)'), surface: read('--surface-card', '#ffffff'),
  }
}

function baseOptions(kind: 'money' | 'percent' = 'money', theme?: string): ChartOptions<any> {
  const palette = colors(theme)
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: prefersReducedMotion() ? false : animConfig,
    interaction: { mode: 'index', intersect: false },
    transitions: { active: { animation: { duration: prefersReducedMotion() ? 0 : 220 } } },
    layout: { padding: { top: 4, right: 6, bottom: 0, left: 2 } },
    plugins: {
      legend: { display: true, position: 'bottom', labels: { usePointStyle: true, pointStyle: 'circle', boxWidth: 7, boxHeight: 7, padding: 16, color: palette.muted, font: { size: 10, weight: 600 } } },
      tooltip: {
        enabled: true,
        animations: { numbers: { duration: prefersReducedMotion() ? 0 : 180, easing: 'easeOutQuart' }, opacity: { duration: prefersReducedMotion() ? 0 : 180 } },
        backgroundColor: 'rgba(17, 24, 39, 0.96)', borderColor: palette.border, borderWidth: 1,
        titleColor: '#fff', bodyColor: '#f8fafc', padding: 12, cornerRadius: 12, displayColors: true,
        boxPadding: 4, callbacks: { label: (item: any) => kind === 'percent' ? `${item.dataset.label ? `${item.dataset.label}: ` : ''}${Number(item.parsed?.y ?? item.parsed ?? 0).toFixed(1)}%` : `${item.dataset.label ? `${item.dataset.label}: ` : ''}${formatINR(Number(item.parsed?.y ?? item.parsed?.x ?? item.parsed ?? 0))}` },
      },
    },
    scales: {
      x: { ticks: { color: palette.muted, maxRotation: 0, autoSkip: true, padding: 8, font: { size: 9, weight: 500 } }, grid: { display: false }, border: { display: false } },
      y: { beginAtZero: true, ticks: { color: palette.muted, padding: 8, font: { size: 9, weight: 500 }, callback: (value: string | number) => kind === 'percent' ? `${value}%` : formatINR(Number(value), 0) }, grid: { color: rgba(palette.muted, 0.12), drawTicks: false }, border: { display: false } },
    },
  }
}

export default function VisualIntelligenceGrid({ transactions, cashFlowBuckets, accounts, budgets, liquidBalance, p2pPayable, privacyMode, rangeStart, rangeEnd, setRangeStart, setRangeEnd, updating, rangeError, onRetry, dataRangeStart, dataRangeEnd }: Props) {
  const { themeMode } = useTheme()
  const palette = useMemo(() => colors(themeMode), [themeMode])
  const model = useMemo(() => dashboardVisualModel(transactions, cashFlowBuckets), [transactions, cashFlowBuckets])
  const { income, expense, net, savingsRate } = model
  const chartBuckets = cashFlowBuckets
  const chartLabels = useMemo(() => cashFlowBuckets.map(bucket => formatIndiaDate(bucket.start, bucket.start === bucket.end ? { month: 'short', day: 'numeric' } : { month: 'short', year: '2-digit' })), [cashFlowBuckets])
  const displayDate = (value: string) => value.split('-').reverse().join('-')
  const formatted = (value: number) => rangeError ? 'Unavailable' : updating && !dataRangeStart ? 'Updating...' : privacyMode ? '••••' : formatINR(value, 0)
  const trendData: ChartData<'line'> = useMemo(() => ({ labels: chartLabels, datasets: [
    { label: 'Income', data: chartBuckets.map(bucket => bucket.income), borderColor: palette.income, backgroundColor: (context: any) => chartGradient(context, palette.income), fill: true, tension: .35, borderWidth: 3, pointRadius: chartBuckets.length === 1 ? 4 : 0, pointHoverRadius: 5, pointHoverBorderWidth: 2, pointHoverBorderColor: palette.surface, cubicInterpolationMode: 'monotone' },
    { label: 'Expense', data: chartBuckets.map(bucket => bucket.expense), borderColor: palette.outflow, backgroundColor: 'transparent', borderDash: [5, 5], tension: .35, borderWidth: 2, pointRadius: chartBuckets.length === 1 ? 4 : 0, pointHoverRadius: 5, cubicInterpolationMode: 'monotone' },
  ] }), [chartBuckets, chartLabels, palette])
  const netData: ChartData<'bar'> = useMemo(() => ({ labels: chartLabels, datasets: [{ label: 'Net cash flow', data: chartBuckets.map(bucket => bucket.income - bucket.expense), backgroundColor: (context: any) => barGradient(context, Number(context.raw || 0) < 0 ? palette.tones.dark : palette.tones.midLight), borderRadius: 7, borderSkipped: false, maxBarThickness: 30 }] }), [chartBuckets, chartLabels, palette])
  const budgetScore = budgets.length ? Math.max(0, Math.min(100, budgets.reduce((sum, row) => sum + Math.max(0, 100 - Number(row.utilizationPercent || 0)), 0) / budgets.length)) : null
  // Vault values remain behind their existing authentication gate, including geometry.
  const resilience = [Math.max(0, Math.min(100, (savingsRate || 0) * 2)), Math.max(0, Math.min(100, 100 - (income > 0 ? p2pPayable / income * 100 : (p2pPayable > 0 ? 100 : 0)))), Math.max(0, Math.min(100, liquidBalance > 0 ? 75 : 15)), null, budgetScore]
  const factorLabels = ['Savings velocity', 'Debt-to-income', 'Liquidity', 'Vault progress', 'Budget discipline']
  const radarData: ChartData<'radar'> = { labels: factorLabels, datasets: [{ label: 'Resilience indicators', data: resilience, borderColor: palette.ink, backgroundColor: rgba(palette.ink, .13), pointBackgroundColor: palette.surface, pointBorderColor: palette.ink, pointBorderWidth: 2, pointRadius: 4, pointHoverRadius: 6, borderWidth: 2, tension: 0 }] }
  const allocation = useMemo(() => {
    const sums = new Map<string, number>()
    for (const account of accounts) {
      const type = (account.type || account.account_type || '').toLowerCase()
      if (['credit', 'credit_card', 'pay_later', 'loan'].includes(type)) continue
      const value = Math.max(0, Number(account.balance || 0))
      const label = type === 'bank' || /checking|current/.test(type) ? 'Checking / bank' : type === 'cash' ? 'Cash' : type === 'wallet' ? 'Wallets' : /invest|mutual|stock|fund/.test(type) ? 'Investments' : 'Other assets'
      if (value > 0) sums.set(label, (sums.get(label) || 0) + value)
    }
    return [...sums].map(([label, value]) => ({ label, value }))
  }, [accounts])
  const chartOptions = useMemo(() => baseOptions('money', themeMode), [themeMode])
  const hasFlow = income !== 0 || expense !== 0
  const sourceLink = updating || rangeError ? null : <Link className="ed-link text-xs" to={buildReportPath({ from: rangeStart, to: rangeEnd })}>Open source report →</Link>
  const exactFlow = chartBuckets.map(bucket => ({ label: `${formatIndiaDate(bucket.start)} · net`, value: bucket.income - bucket.expense }))
  const lineDetails = <><ExactValues rows={[{ label: 'Income', value: income }, { label: 'Expenses (fees included)', value: expense }, { label: 'Net flow', value: net }]} /><p className="rr-visual-note">Daily or monthly recorded totals. Internal transfers are excluded; transaction fees count once. Lines connect observations without predicting future balances.</p>{sourceLink}</>
  const hiddenDetails = <p className="rr-visual-note">{rangeError ? "Details are unavailable for the selected range." : updating && !dataRangeStart ? "Figures are loading for the selected range." : "Details are hidden in privacy mode."}</p>
  const blocked = privacyMode ? <HiddenVisual /> : rangeError ? <EmptyVisual>Selected range unavailable. Retry to load figures.</EmptyVisual> : updating && !dataRangeStart ? <EmptyVisual>Loading selected range...</EmptyVisual> : null
  return <div className="visual-intelligence-grid mt-4" aria-label="Financial visual intelligence charts" data-privacy-mode={privacyMode ? 'true' : 'false'} data-range-loading={updating ? 'true' : 'false'}>
    <RangeStatus updating={updating} error={rangeError} start={dataRangeStart} end={dataRangeEnd} onRetry={onRetry} />
    <div className="cash-flow-overview visual-grid-full" aria-label="Selected date range and cash flow totals">
      <div className="cash-flow-date-range" aria-label="Visual dashboard date range">
        <label className="cash-flow-date-field">
          <span className="cash-flow-date-label">From</span>
          <span className="cash-flow-date-value" aria-hidden="true">{displayDate(rangeStart)}</span>
          <DateInput aria-label="From date" type="date" value={rangeStart} onChange={event => {
            const selected = event.target.value
            setRangeStart(selected)
            if (selected > rangeEnd) setRangeEnd(selected)
          }} />
        </label>
        <label className="cash-flow-date-field">
          <span className="cash-flow-date-label">To</span>
          <span className="cash-flow-date-value" aria-hidden="true">{displayDate(rangeEnd)}</span>
          <DateInput aria-label="To date" type="date" value={rangeEnd} onChange={event => {
            const selected = event.target.value
            setRangeEnd(selected)
            if (selected < rangeStart) setRangeStart(selected)
          }} />
        </label>
      </div>
      <div className="cash-flow-summary" aria-label="Cash flow totals for selected dates">
        <div className="cash-flow-summary-item cash-flow-summary-income"><span>Income</span><strong><AnimatedNumber value={income} format={formatted} duration={animConfig.duration} /></strong></div>
        <div className="cash-flow-summary-item cash-flow-summary-expenses"><span>Expenses</span><strong><AnimatedNumber value={expense} format={formatted} duration={animConfig.duration} /></strong></div>
        <div className={`cash-flow-summary-item cash-flow-summary-net ${net < 0 ? 'is-negative' : 'is-positive'}`}><span>Net flow</span><strong><AnimatedNumber value={net} format={formatted} duration={animConfig.duration} /></strong></div>
      </div>
    </div>

    <Card title="Cash flow trend" subtitle="Income and spending, in perspective" className="visual-grid-trend" details={privacyMode || rangeError || updating && !dataRangeStart ? hiddenDetails : lineDetails}>
      {blocked ? blocked : !hasFlow ? <EmptyVisual /> : <div className="visual-chart visual-chart--wide"><Line aria-label="Cash flow trend" role="img" data-rr-theme={themeMode} data={trendData} options={chartOptions} /></div>}
    </Card>
    <Card title="Savings rate" subtitle="The share of income left after expenses" className="visual-grid-gauge" details={privacyMode || rangeError ? hiddenDetails : <><ExactValues rows={[{ label: 'Income', value: income }, { label: 'Net flow', value: net }]} /><p className="rr-visual-note">(Income − expenses) ÷ income. The reading retains negative values; arc geometry is bounded to 0–100%. Without income the rate is not applicable.</p></>}>
      {blocked ? blocked : <SegmentedGauge value={savingsRate} />}
    </Card>
    <Card title="Expense breakdown" subtitle="Every category remains part of the total" className="visual-grid-standard" details={privacyMode || rangeError ? hiddenDetails : <><ExactValues rows={model.expenseRows} /><p className="rr-visual-note">Includes transaction fees. Smaller categories are combined as Other.</p>{sourceLink}</>}>
      {blocked ? blocked : model.hasExpenseAdjustments ? <EmptyVisual>Signed adjustments are listed in exact values.</EmptyVisual> : <CompositionChart rows={model.expenseGroups} label="Total spent" />}
    </Card>
    <Card title="Top outflows" subtitle="Largest payees · the remainder stays visible" className="visual-grid-standard" details={privacyMode || rangeError ? hiddenDetails : <><ExactValues rows={model.merchantRows} />{sourceLink}</>}>
      {blocked ? blocked : !model.merchantGroups.length ? <EmptyVisual /> : <div className="rr-ranked-bars">{model.merchantGroups.map((row, i) => <div className="rr-ranked-row" key={row.label} tabIndex={0}><div><span title={row.label}>{row.label}</span><strong>{formatINR(row.value, 0)}</strong></div><div className="rr-chart-tooltip"><b>{row.label}</b><span>{formatINR(row.value)}</span></div><div className="rr-ranked-track" role="img" aria-label={`${row.label}: ${formatINR(row.value)}`}><i style={{ width: `${row.value / Math.max(...model.merchantGroups.map(item => item.value), 1) * 100}%`, background: VISUAL_TONES[i % 6], animationDelay: `${i * 55}ms` }} /></div></div>)}</div>}
    </Card>
    <Card title="Income streams" subtitle="Sources of recorded income" className="visual-grid-standard" details={privacyMode || rangeError ? hiddenDetails : <><ExactValues rows={model.incomeRows} /><p className="rr-visual-note">Grouped from recorded category and description. Unmatched entries remain Other income.</p>{sourceLink}</>}>
      {blocked ? blocked : model.hasIncomeAdjustments ? <EmptyVisual>Signed adjustments are listed in exact values.</EmptyVisual> : <CompositionChart rows={model.incomeGroups} label="Total income" pie />}
    </Card>
    <Card title="Net cash flow" subtitle="Above zero: retained · below zero: shortfall" className="visual-grid-standard" details={privacyMode || rangeError ? hiddenDetails : <><ExactValues rows={exactFlow} />{sourceLink}</>}>
      {blocked ? blocked : !hasFlow ? <EmptyVisual /> : <div className="visual-chart"><Bar aria-label="Net cash flow" role="img" data-rr-theme={themeMode} data={netData} options={{ ...chartOptions, plugins: { ...chartOptions.plugins, legend: { display: false } } }} /></div>}
    </Card>
    <Card title="Liquid capital allocation" subtitle="Current gross assets · each account counted once" className="visual-grid-standard" details={privacyMode || rangeError ? hiddenDetails : <><ExactValues rows={allocation} /><p className="rr-visual-note">Credit accounts and negative balances are not assets. Vault savings are separate assets included in net worth. They are kept out of this account-only chart to protect vault amounts.</p><Link className="ed-link text-xs" to="/vaults">View protected savings →</Link></>}>
      {blocked ? blocked : <CompositionChart rows={allocation} label="Gross assets" />}
    </Card>
    <Card title="Financial resilience" subtitle="Existing indicators · each factor explained" className="visual-grid-standard" details={privacyMode || rangeError ? hiddenDetails : <><ExactValues rows={resilience.flatMap((value, i) => value === null ? [] : [{ label: factorLabels[i], value }])} percent /><p className="rr-visual-note">Existing scale (0–100): savings velocity is twice the bounded savings rate; debt-to-income uses recorded P2P payable against range income; liquidity is 75 for a positive spendable balance, otherwise 15. Budget discipline is average unused budget percentage. These are dashboard indicators, not a credit score. Vault progress stays protected; unconfigured budgets are unavailable rather than invented.</p><Link className="ed-link text-xs" to="/financial-health">Open financial wellness →</Link></>}>
      {blocked ? blocked : !accounts.length && !hasFlow ? <EmptyVisual>No accounts or cash flow to assess yet.</EmptyVisual> : <div className="visual-chart"><Radar aria-label="Financial resilience indicators; vault progress protected" role="img" data-rr-theme={themeMode} data={radarData} options={{ ...baseOptions('percent'), scales: { r: { min: 0, max: 100, ticks: { display: false }, pointLabels: { color: palette.muted, font: { size: 9 } }, grid: { color: palette.border }, angleLines: { color: palette.border } } }, plugins: { ...baseOptions('percent').plugins, legend: { display: false } } }} /></div>}
    </Card>
    {privacyMode && <p className="visual-intelligence-hidden visual-grid-full">Chart details are hidden while privacy mode is on.</p>}
  </div>
}
