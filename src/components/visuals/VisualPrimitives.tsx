import { useChartMorphValues } from '../../hooks/useChartMorphValues'
import { memo, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import AnimatedNumber from '../motion/AnimatedNumber'
import { formatINR } from '../../lib/formatCurrency'
import { arcPath, type VisualGroup } from '../../lib/dashboardVisualModel'
import './visual-primitives.css'
import type { CashFlowBucket } from '../../lib/dashboardCashFlow'
import { formatIndiaDate } from '../../lib/financeDate'
import { VISUAL_TONES } from './visualPalette'

/** Outer entrances belong to PageMotion; chart internals belong to their own renderer. */
export function VisualCard({ title, subtitle, className = '', children, details }: { title: string; subtitle?: ReactNode; className?: string; children: ReactNode; details?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [ready, setReady] = useState(() => typeof IntersectionObserver === 'undefined')
  const [detailsOpen, setDetailsOpen] = useState(false)
  useEffect(() => {
    if (ready || !ref.current) return
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { setReady(true); observer.disconnect() }
    }, { threshold: .04 })
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [ready])
  return <article className={`visual-intelligence-card rr-visual-card ${className}`}>
    <header><h3>{title}</h3>{subtitle && <p className="rr-visual-subtitle">{subtitle}</p>}</header>
    <div ref={ref} className="rr-visual-body" data-rr-chart-owned>{ready ? children : <div className="rr-visual-placeholder" aria-label="Chart loads when visible" />}</div>
    {details && <details className="rr-visual-details" onToggle={event => setDetailsOpen(event.currentTarget.open)}><summary>Details &amp; exact values</summary><div data-rr-chart-owned>{detailsOpen ? details : null}</div></details>}
  </article>
}

export function HiddenVisual() { return <div className="rr-visual-state" role="status"><span aria-hidden="true">◌</span>Hidden in privacy mode</div> }
export function EmptyVisual({ children = 'No recorded activity in this range.' }: { children?: ReactNode }) { return <div className="rr-visual-state"><span aria-hidden="true">◌</span>{children}</div> }

export function RangeStatus({ updating, error, start, end, onRetry }: { updating?: boolean; error?: string | null; start?: string; end?: string; onRetry?: () => void }) {
  if (error) return <div className="rr-range-status" role="alert"><span>{error} Figures are unavailable for the selected dates.</span>{onRetry && <button type="button" onClick={onRetry}>Retry range</button>}</div>
  if (!updating) return null
  return <p className="rr-range-status" role="status">{start && end ? `Showing ${formatIndiaDate(start)} – ${formatIndiaDate(end)} while the selected range loads.` : 'Loading selected range…'}</p>
}

export const CompositionChart = memo(function CompositionChart({ rows, label, pie = false }: { rows: VisualGroup[]; label: string; pie?: boolean }) {
  const total = rows.reduce((sum, row) => sum + row.value, 0)
  const root = useRef<HTMLDivElement>(null)
  const values = useChartMorphValues(rows.map(row => row.value), true, root, rows.map(row => row.label))
  const [hovered, setHovered] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const activeLabel = hovered ?? selected
  const active = rows.findIndex(row => row.label === activeLabel)
  const activeRow = active >= 0 ? rows[active] : null
  if (total <= 0 || !rows.length) return <EmptyVisual />
  const shownTotal = values.reduce((sum, value) => sum + value, 0) || total
  return <div ref={root} className={`rr-composition ${pie ? 'is-pie' : ''}`}>
    <div className="rr-composition-figure">
      <svg viewBox="0 0 160 160" aria-label={label} role="img">
        <circle cx="80" cy="80" r={pie ? 47 : 56} fill={pie ? 'var(--line)' : 'none'} stroke={pie ? 'none' : 'var(--line)'} strokeWidth={pie ? 0 : 16} />
        {rows.map((row, i) => {
          const angle = Math.max(0, values[i] / shownTotal * 360), start = -90 + values.slice(0, i).reduce((sum, value) => sum + value, 0) / shownTotal * 360
          const gap = Math.min(2.5, angle * .15)
          const path = arcPath(80, 80, pie ? 47 : 56, start + gap / 2, start + angle - gap / 2)
          return <path key={row.label} d={pie ? `${path} L 80 80 Z` : path} fill={pie ? VISUAL_TONES[i % 8] : 'none'} stroke={pie ? 'var(--surface-card)' : VISUAL_TONES[i % 8]} strokeWidth={pie ? 2 : 16} pathLength="1" className="rr-composition-arc" tabIndex={0} role="button" aria-label={row.label + ': ' + formatINR(row.value)} aria-pressed={selected === row.label} onPointerEnter={() => setHovered(row.label)} onPointerLeave={() => setHovered(null)} onFocus={() => setHovered(row.label)} onBlur={() => setHovered(null)} onClick={() => setSelected(selected === row.label ? null : row.label)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelected(selected === row.label ? null : row.label) } }} style={{ transform: active === i ? 'translate(' + Math.cos((start + angle / 2) * Math.PI / 180) * 5 + 'px,' + Math.sin((start + angle / 2) * Math.PI / 180) * 5 + 'px)' : 'translate(0,0)', '--segment-delay': `${i * 55}ms`, '--segment-opacity': active < 0 || active === i ? 1 : .3 } as CSSProperties}><title>{row.label}: {formatINR(row.value)} · {(row.value / total * 100).toFixed(1)}%</title></path>
        })}
      </svg>
      <div className={'rr-chart-tooltip' + (activeRow ? ' is-visible' : '')} aria-hidden={!activeRow}><b>{activeRow?.label}</b><span>{activeRow ? formatINR(activeRow.value) + ' · ' + (activeRow.value / total * 100).toFixed(1) + '%' : ''}</span></div>
      {!pie && <div className="rr-composition-center"><strong style={{ fontSize: `${Math.max(7, Math.min(12, 96 / (formatINR(total, 0).length * .62)))}px` }}><AnimatedNumber value={total} format={value => formatINR(value, 0)} duration={750} /></strong><span>{label}</span></div>}
    </div>
    <ul className="rr-composition-key">{rows.map((row, i) => <li key={row.label}><button type="button" aria-pressed={selected === row.label} onClick={() => setSelected(selected === row.label ? null : row.label)} onFocus={() => setHovered(row.label)} onBlur={() => setHovered(null)} onPointerEnter={() => setHovered(row.label)} onPointerLeave={() => setHovered(null)}><i style={{ background: VISUAL_TONES[i % 8] }} /><span>{row.label}</span><b>{(row.value / total * 100).toFixed(1)}%</b><small>{formatINR(row.value)}</small></button></li>)}</ul>
  </div>
})

export const SegmentedGauge = memo(function SegmentedGauge({ value }: { value: number | null }) {
  const root = useRef<HTMLDivElement>(null)
  const [bounded] = useChartMorphValues([Math.max(0, Math.min(100, value ?? 0))], true, root)
  return <div ref={root} className="rr-segmented-gauge" tabIndex={0}>
    <svg viewBox="0 0 200 116" role="img" aria-label={value === null ? 'Savings rate unavailable without income' : `Savings rate ${value.toFixed(1)} percent`}>
      {Array.from({ length: 24 }, (_, i) => <g key={i} className="rr-gauge-enter" style={{ animationDelay: `${i * 20}ms` }}><path d={arcPath(100, 96, 76, 180 + i * 7.5 + 1, 180 + (i + 1) * 7.5 - 1)} fill="none" stroke="var(--line)" strokeWidth="13" /><path d={arcPath(100, 96, 76, 180 + i * 7.5 + 1, 180 + (i + 1) * 7.5 - 1)} fill="none" stroke={VISUAL_TONES[Math.min(5, Math.floor(i / 4))]} strokeWidth="13" className="rr-gauge-segment" style={{ opacity: Math.min(1, Math.max(0, bounded / 100 * 24 - i)) }} /></g>)}
    </svg>
    <div className="rr-gauge-reading"><strong>{value === null ? '—' : <AnimatedNumber value={value} format={v => `${v.toFixed(1)}%`} duration={750} />}</strong><span>Income retained</span></div>
    <div className="rr-chart-tooltip rr-gauge-tooltip"><b>Savings rate</b><span>{value === null ? 'No income recorded' : value.toFixed(1) + '% of income retained after expenses'}</span></div>
    <div className="rr-gauge-scale"><span>0%</span><span>100%</span></div>
    {value !== null && value < 0 && <p className="rr-visual-note">Expenses exceeded income.</p>}
    {value === null && <p className="rr-visual-note">No income recorded in this range.</p>}
  </div>
})

export function ExactValues({ rows, percent = false }: { rows: VisualGroup[]; percent?: boolean }) {
  return <dl className="rr-exact-values">{rows.map(row => <div key={row.label}><dt>{row.label}</dt><dd>{percent ? `${row.value.toFixed(1)}%` : formatINR(row.value)}</dd></div>)}</dl>
}

export function CompactCoverage({ balance, committed, hidden }: { balance: number; committed: number; hidden: boolean }) {
  const maximum = Math.max(1, balance, committed)
  return <div className="rr-compact-coverage" data-rr-chart-owned aria-label="Monthly commitment coverage">
    {hidden ? <span>Coverage hidden</span> : <>
      <div className="rr-coverage-track" role="img" aria-label={`Liquid balance ${formatINR(balance)}; monthly commitments ${formatINR(committed)}`}>
        <span className="rr-coverage-liquid" style={{ width: `${Math.max(0, balance) / maximum * 100}%` }} />
        <span className="rr-coverage-due" style={{ width: `${Math.max(0, committed) / maximum * 100}%` }} />
      </div>
      <div className="rr-coverage-key"><span>Liquid balance</span><span>Scheduled outflow{committed > balance ? ' · exceeds balance' : ''}</span></div>
    </>}
  </div>
}

export const CompactFlow = memo(function CompactFlow({ buckets, hidden }: { buckets: CashFlowBucket[]; hidden: boolean }) {
  return hidden || !buckets.some(bucket => bucket.income || bucket.expense) ? null : <FlowTrend buckets={buckets} />
})

function FlowTrend({ buckets }: { buckets: CashFlowBucket[] }) {
  const root = useRef<HTMLDivElement>(null)
  const [hovered, setHovered] = useState<number | null>(null)
  const maximum = Math.max(1, ...buckets.flatMap(bucket => [bucket.income, bucket.expense]))
  const sample = (field: 'income' | 'expense', index: number) => {
    const at = index / 63 * (buckets.length - 1), left = Math.floor(at), fraction = at - left
    return (buckets[left][field] * (1 - fraction) + buckets[Math.min(buckets.length - 1, left + 1)][field] * fraction) / maximum
  }
  const values = useChartMorphValues(['income', 'expense'].flatMap(field => Array.from({ length: 64 }, (_, index) => sample(field as 'income' | 'expense', index))), true, root)
  const line = (offset: number) => Array.from({ length: 64 }, (_, i) => (i ? 'L' : 'M') + (8 + i / 63 * 584).toFixed(2) + ',' + (104 - (values[i + offset] || 0) * 92).toFixed(2)).join(' ')
  const label = (date: string) => new Date(date + 'T12:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
  const active = hovered === null ? null : buckets[Math.min(hovered, buckets.length - 1)]
  return <div ref={root} className="rr-compact-flow" data-rr-chart-owned>
    <div className="rr-flow-key"><span><i />Income</span><span><i />Expenses</span><small>Per period</small></div>
    <div className="rr-flow-plot" onPointerLeave={() => setHovered(null)}>
    <svg viewBox="0 0 600 116" preserveAspectRatio="none" role="img" tabIndex={0} aria-label="Income and expense trend by period; use arrow keys or point to inspect" onPointerMove={event => { const r = event.currentTarget.getBoundingClientRect(); setHovered(Math.round(Math.max(0, Math.min(1, (event.clientX - r.left) / r.width)) * (buckets.length - 1))) }} onFocus={() => setHovered(0)} onBlur={() => setHovered(null)} onKeyDown={event => { if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') { event.preventDefault(); setHovered(Math.max(0, Math.min(buckets.length - 1, (hovered ?? 0) + (event.key === 'ArrowRight' ? 1 : -1)))) } }}>
      {[12, 58, 104].map(y => <path key={y} d={'M8,' + y + ' H592'} stroke="currentColor" opacity=".1" strokeDasharray="3 5" />)}
      {(['income', 'expense'] as const).map((field, index) => <g key={field} className={'rr-flow-series rr-flow-' + field}>
        <path className="rr-flow-line" d={line(index * 64)} fill="none" stroke="currentColor" strokeWidth="2.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
      </g>)}
      {active && <line x1={buckets.length === 1 ? 300 : 8 + (hovered || 0) / (buckets.length - 1) * 584} x2={buckets.length === 1 ? 300 : 8 + (hovered || 0) / (buckets.length - 1) * 584} y1="8" y2="108" stroke="currentColor" opacity=".4" strokeDasharray="3 4" />}
    </svg>
    <div className={'rr-chart-tooltip rr-flow-tooltip' + (active ? ' is-visible' : '')} aria-hidden={!active}><b>{active ? label(active.start) : ''}</b><span>{active ? 'Income ' + formatINR(active.income) : ''}</span><span>{active ? 'Expenses ' + formatINR(active.expense) : ''}</span></div>
    </div>
    <div className="rr-flow-dates"><span>{label(buckets[0].start)}</span><span>{label(buckets[buckets.length - 1].end)}</span></div>
  </div>
}
