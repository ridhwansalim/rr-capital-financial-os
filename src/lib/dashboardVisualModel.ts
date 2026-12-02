import type { CashFlowBucket } from './dashboardCashFlow'
const activityDateFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' })

export type VisualTransaction = {
  amount?: number | string | null; fee_amount?: number | string | null
  from_account_id?: string | null; to_account_id?: string | null
  description?: string | null; categoryName?: string | null; counterpartyName?: string | null
  created_at?: string | null
}
export type VisualGroup = { label: string; value: number }
const numeric = (value: unknown) => Number.isFinite(Number(value)) ? Number(value) : 0

/** Fold the tail into an explicit remainder, never silently drop part of a whole. */
export function compactGroups(groups: VisualGroup[], limit = 6): VisualGroup[] {
  const sorted = groups.filter(row => row.value > 0).sort((a, b) => b.value - a.value)
  if (sorted.length <= limit) return sorted
  const kept = sorted.slice(0, limit - 1)
  let remainderLabel = 'Other'
  while (kept.some(row => row.label === remainderLabel)) remainderLabel = `${remainderLabel} (combined)`
  return [...kept, { label: remainderLabel, value: sorted.slice(limit - 1).reduce((sum, row) => sum + row.value, 0) }]
}

export function dashboardVisualModel(transactions: VisualTransaction[], buckets: CashFlowBucket[]) {
  const expenses = new Map<string, number>(), merchants = new Map<string, number>(), streams = new Map<string, number>()
  const days = new Map<string, number>()
  const add = (map: Map<string, number>, label: string, amount: number) => map.set(label, (map.get(label) || 0) + amount)
  for (const tx of transactions) {
    const amount = numeric(tx.amount), fee = numeric(tx.fee_amount)
    const outflow = (!tx.to_account_id ? amount : 0) + fee
    if (outflow !== 0) {
      add(expenses, !tx.to_account_id ? tx.categoryName || 'Uncategorized' : 'Transfer / transaction fees', outflow)
      add(merchants, tx.counterpartyName || tx.description?.trim() || 'Other outflow', outflow)
    }
    if (!tx.from_account_id && amount !== 0) {
      const text = `${tx.categoryName || ''} ${tx.description || ''}`.toLowerCase()
      const label = /salary|payroll|wage/.test(text) ? 'Primary salary' : /dividend|interest|coupon/.test(text) ? 'Dividends & interest' : /freelance|side|consult|business/.test(text) ? 'Freelance / side income' : 'Other income'
      add(streams, label, amount)
    }
    if (tx.created_at) {
      const date = new Date(tx.created_at)
      if (Number.isFinite(date.getTime())) {
        const parts = activityDateFormatter.formatToParts(date)
        const part = (type: string) => parts.find(value => value.type === type)?.value || ''
        add(days, `${part('year')}-${part('month')}-${part('day')}`, 1)
      }
    }
  }
  const rows = (map: Map<string, number>) => [...map].map(([label, value]) => ({ label, value }))
  const income = buckets.reduce((sum, bucket) => sum + numeric(bucket.income), 0)
  const expense = buckets.reduce((sum, bucket) => sum + numeric(bucket.expense), 0)
  const categories = compactGroups(rows(expenses), 7)
  const partitionTotal = rows(expenses).reduce((sum, row) => sum + row.value, 0)
  // If records and bucket summaries are not in sync, use the authoritative single total.
  const reconciled = Math.abs(partitionTotal - expense) < 0.01 && Math.abs(categories.reduce((sum, row) => sum + row.value, 0) - expense) < 0.01
  const waterfallExpenses = reconciled ? categories : expense !== 0 ? [{ label: 'Recorded expenses', value: expense }] : []
  return {
    income, expense, net: income - expense,
    savingsRate: income > 0 ? (income - expense) / income * 100 : null,
    expenseGroups: categories, merchantGroups: compactGroups(rows(merchants), 6), incomeGroups: compactGroups(rows(streams)),
    expenseRows: rows(expenses), merchantRows: rows(merchants), incomeRows: rows(streams),
    hasExpenseAdjustments: rows(expenses).some(row => row.value < 0), hasIncomeAdjustments: rows(streams).some(row => row.value < 0),
    waterfallExpenses, reconciled, days,
  }
}

/** Exact-coordinate arcs avoid CSS transform-origin differences across SVG/WebView. */
export function arcPath(cx: number, cy: number, radius: number, start: number, end: number) {
  const point = (angle: number) => [cx + radius * Math.cos(angle * Math.PI / 180), cy + radius * Math.sin(angle * Math.PI / 180)]
  const [x1, y1] = point(start), [x2, y2] = point(Math.min(end, start + 359.999))
  return `M ${x1} ${y1} A ${radius} ${radius} 0 ${end - start > 180 ? 1 : 0} 1 ${x2} ${y2}`
}
