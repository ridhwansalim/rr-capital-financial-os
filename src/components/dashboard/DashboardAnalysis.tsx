import { useChartMorphValues } from '../../hooks/useChartMorphValues'
import { useMemo, useState, useRef, useLayoutEffect } from 'react'
import { Link } from 'react-router-dom'
import type { CashFlowBucket } from '../../lib/dashboardCashFlow'
import { dashboardVisualModel, type VisualTransaction } from '../../lib/dashboardVisualModel'
import { formatINR } from '../../lib/formatCurrency'
import { formatIndiaDate } from '../../lib/financeDate'
import { ExactValues, HiddenVisual, VisualCard } from '../visuals/VisualPrimitives'
import { VISUAL_TONES } from '../visuals/visualPalette'
import { buildReportPath } from '../../lib/reportNavigation'

export default function DashboardAnalysis({ transactions, buckets, rangeStart, rangeEnd, privacyMode }: { transactions: VisualTransaction[]; buckets: CashFlowBucket[]; rangeStart: string; rangeEnd: string; privacyMode: boolean }) {
  const analysisRef = useRef<HTMLDivElement>(null)
  const [countsOpen, setCountsOpen] = useState(false)
  useLayoutEffect(() => {
    const root = analysisRef.current
    const peer = root?.querySelector<HTMLElement>('.rr-analysis-waterfall-card')
    const activityCard = root?.querySelector<HTMLElement>('.rr-analysis-activity-card')
    if (!root || !peer || !activityCard) return
    let frame = 0
    const fit = () => {
      root.style.setProperty('--analysis-peer-height', `${peer.offsetHeight}px`)
      const table = activityCard.querySelector<HTMLElement>('.rr-activity-table')
      if (!table?.closest('details')?.open) return
      const style = getComputedStyle(activityCard)
      const bottomInset = parseFloat(style.paddingBottom) + parseFloat(style.borderBottomWidth)
      const room = activityCard.getBoundingClientRect().bottom - table.getBoundingClientRect().top - bottomInset
      root.style.setProperty('--activity-counts-height', `${Math.max(0, Math.floor(room))}px`)
    }
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(fit) }
    const observer = new ResizeObserver(schedule)
    observer.observe(peer)
    const body = activityCard.querySelector('.rr-visual-body')
    if (body) observer.observe(body)
    fit()
    return () => { cancelAnimationFrame(frame); observer.disconnect() }
  }, [countsOpen])
  const model = useMemo(() => dashboardVisualModel(transactions, buckets), [transactions, buckets])
  const [selection, setSelection] = useState<{ day: string; range: string } | null>(null)
  const selectedDay = selection?.range === `${rangeStart}/${rangeEnd}` ? selection.day : null
  const setSelectedDay = (day: string) => setSelection({ day, range: `${rangeStart}/${rangeEnd}` })
  const activity = useMemo(() => {
    const start = Date.parse(`${rangeStart}T00:00:00Z`), end = Date.parse(`${rangeEnd}T00:00:00Z`)
    if (!Number.isFinite(start) || !Number.isFinite(end)) return { dates: [], limited: false, offset: 0 }
    const first = Math.max(start, end - 365 * 86400000)
    const dates: string[] = []
    for (let day = first; day <= end; day += 86400000) dates.push(new Date(day).toISOString().slice(0, 10))
    return { dates, limited: first > start, offset: (new Date(first).getUTCDay() + 6) % 7 }
  }, [rangeStart, rangeEnd])
  const steps = useMemo(() => {
    const reductions = model.waterfallExpenses.reduce<Array<{label: string; value: number; from: number; to: number}>>((list, row) => {
      const from = list.length ? list[list.length - 1].to : model.income
      return [...list, { label: row.label, value: -row.value, from, to: from - row.value }]
    }, [])
    return [{ label: 'Income', value: model.income, from: 0, to: model.income }, ...reductions, { label: 'Net flow', value: model.net, from: 0, to: model.net }]
  }, [model])
  const maxActivity = Math.max(1, ...model.days.values())
  const selectedCount = selectedDay ? model.days.get(selectedDay) || 0 : null
  return <div ref={analysisRef} className="rr-analysis-grid">
    <VisualCard className="rr-analysis-waterfall-card" title="Income to net flow" subtitle="A reconciliation of the selected period">
      {privacyMode ? <HiddenVisual /> : <>
        <AnimatedWaterfall steps={steps} />
        <ExactValues rows={steps.map((step, i) => ({ label: i > 0 && i < steps.length - 1 ? `${i}. ${step.label}` : step.label, value: step.value }))} />
        <p className="rr-visual-note">Fees are included once. Internal transfers and vault movements are not deducted again.{!model.reconciled && ' Category detail is not aligned with the current summary; the recorded expense total is shown.'}</p>
        <Link className="ed-link text-xs" to={buildReportPath({ from: rangeStart, to: rangeEnd })}>Open source report →</Link>
      </>}
    </VisualCard>
    <VisualCard className="rr-analysis-activity-card" title="Daily activity" subtitle="Recorded entries per day · includes transfers">
      {privacyMode ? <HiddenVisual /> : <>
        <div className="rr-activity-grid" aria-label="Daily transaction activity" style={{ maxWidth: `${Math.ceil((activity.dates.length + activity.offset) / 7) * 18}px` }}>
          {Array.from({ length: activity.offset }, (_, i) => <span key={`offset-${i}`} />)}
          {activity.dates.map(date => { const count = model.days.get(date) || 0; return <button key={date} type="button" title={`${formatIndiaDate(date)}: ${count} entries`} aria-label={`${formatIndiaDate(date)}: ${count} entries`} aria-pressed={date === selectedDay} style={{ '--activity': count ? .18 + count / maxActivity * .82 : 0 } as React.CSSProperties} onClick={() => setSelectedDay(date)} /> })}
        </div>
        <p className="rr-activity-reading" aria-live="polite">{selectedDay ? `${formatIndiaDate(selectedDay)} · ${selectedCount} recorded ${selectedCount === 1 ? 'entry' : 'entries'}` : 'Choose a day to inspect its activity.'}</p>
        <p className="rr-visual-note">{activity.limited ? 'Showing the last 366 days of the selected range.' : `${formatIndiaDate(rangeStart)} – ${formatIndiaDate(rangeEnd)}`} · darker cells mean more entries.</p>
        <details className="rr-visual-details" open={countsOpen} onToggle={event => setCountsOpen(event.currentTarget.open)}><summary>Daily counts</summary><div className="rr-activity-table" role="region" aria-label="Daily transaction counts" tabIndex={0}><dl className="rr-exact-values">{activity.dates.filter(date => model.days.has(date)).map(date => <div key={date}><dt>{formatIndiaDate(date)}</dt><dd>{model.days.get(date)} entries</dd></div>)}</dl></div></details>
      </>}
    </VisualCard>
  </div>
}


function AnimatedWaterfall({ steps }: { steps: { label: string; value: number; from: number; to: number }[] }) {
  const root = useRef<HTMLDivElement>(null)
  const [hovered, setHovered] = useState<number | null>(null)
  const low = Math.min(0, ...steps.map(step => Math.min(step.from, step.to))), high = Math.max(1, ...steps.map(step => Math.max(step.from, step.to)))
  const y = (value: number) => 180 - (value - low) / (high - low) * 150
  const geometry = useChartMorphValues(steps.flatMap(step => [y(Math.max(step.from, step.to)), Math.max(1, Math.abs(y(step.from) - y(step.to))), y(step.to)]).concat(y(0)), false, root, steps.flatMap(step => [step.label + '-y', step.label + '-h', step.label + '-to']).concat('baseline'))
  const width = 320 / Math.max(1, steps.length)
  return <div ref={root} className="rr-waterfall-figure" onPointerLeave={() => setHovered(null)}>
    <svg viewBox="0 0 360 220" className="rr-waterfall" role="img" aria-label="Income to net flow reconciliation">
      <line x1="20" x2="340" y1={geometry[steps.length * 3]} y2={geometry[steps.length * 3]} strokeDasharray="3 4" />
      {steps.map((step, i) => <g key={step.label + i} tabIndex={0} onPointerEnter={() => setHovered(i)} onFocus={() => setHovered(i)} onBlur={() => setHovered(null)} style={{ opacity: hovered === null || hovered === i ? 1 : .35 }}>
        <rect x={20 + width * i + 4} y={geometry[i * 3]} width={Math.max(1, width - 10)} height={Math.max(1, geometry[i * 3 + 1])} rx="5" fill={VISUAL_TONES[i === 0 ? 0 : i === steps.length - 1 ? 2 : 3 + i % 3]}><title>{step.label}: {formatINR(step.value)}</title></rect>
        {i < steps.length - 1 && <line x1={20 + width * (i + 1) - 6} x2={20 + width * (i + 1) + 4} y1={geometry[i * 3 + 2]} y2={geometry[i * 3 + 2]} strokeDasharray="3 3" />}
        <text x={20 + width * i + width / 2} y="207" textAnchor="middle">{i === 0 ? 'Income' : i === steps.length - 1 ? 'Net' : i}</text>
      </g>)}
    </svg>
    <div className={'rr-chart-tooltip' + (hovered !== null ? ' is-visible' : '')} aria-hidden={hovered === null}><b>{hovered !== null ? steps[hovered]?.label : ''}</b><span>{hovered !== null && steps[hovered] ? formatINR(steps[hovered].value) : ''}</span></div>
  </div>
}
