import { lazy, Suspense, useId, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import type { CashFlowBucket } from '../../lib/dashboardCashFlow'
import type { VisualTransaction } from '../../lib/dashboardVisualModel'
import { RangeStatus } from '../visuals/VisualPrimitives'
const Analysis = lazy(() => import('./DashboardAnalysis'))

export default function ExpandableDashboardAnalysis(props: { transactions: VisualTransaction[]; buckets: CashFlowBucket[]; rangeStart: string; rangeEnd: string; privacyMode: boolean; updating?: boolean; rangeError?: string | null; onRetry?: () => void }) {
  const [expanded, setExpanded] = useState(false)
  const id = useId()
  return <section className="rr-dashboard-analysis" aria-label="Deeper dashboard analysis">
    <button type="button" className="rr-analysis-toggle" aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(value => !value)}><div>Explore your cash flow<span>Income-to-net waterfall · daily activity</span></div><ChevronDown /></button>
    <div id={id} hidden={!expanded}>{expanded && (props.rangeError ? <RangeStatus error={props.rangeError} onRetry={props.onRetry} /> : props.updating ? <p className="p-4 text-xs" role="status">Updating selected range…</p> : <Suspense fallback={<p className="p-4 text-xs" role="status">Preparing analysis…</p>}><Analysis {...props} /></Suspense>)}</div>
  </section>
}
