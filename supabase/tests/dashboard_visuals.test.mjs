import assert from 'node:assert/strict'
import { dashboardVisualModel, compactGroups, arcPath } from '../../src/lib/dashboardVisualModel.ts'
import { buildCashFlowBuckets } from '../../src/lib/dashboardCashFlow.ts'

const transactions = [
  { amount: 1000, fee_amount: 2, from_account_id: null, to_account_id: 'a', categoryName: 'Salary', created_at: '2026-10-01T20:00:00Z' },
  { amount: 100, fee_amount: 3, from_account_id: 'a', to_account_id: null, categoryName: 'Food', created_at: '2026-10-02T00:00:00Z' },
  { amount: 400, fee_amount: 5, from_account_id: 'a', to_account_id: 'b', created_at: '2026-10-02T01:00:00Z' },
]
const buckets = buildCashFlowBuckets(transactions.map(tx => ({ ...tx, date: '2026-10-02' })), '2026-10-01', '2026-10-03').buckets
const model = dashboardVisualModel(transactions, buckets)
assert.equal(model.income, 1000)
assert.equal(model.expense, 110, 'income, expense and internal-transfer fees count exactly once')
assert.equal(model.net, 890)
assert.equal(model.expenseGroups.reduce((sum, row) => sum + row.value, 0), 110)
assert.equal(model.income - model.waterfallExpenses.reduce((sum, row) => sum + row.value, 0), model.net)
assert.equal(model.days.get('2026-10-02'), 3, 'activity uses India dates and includes transfers')

const many = Array.from({ length: 100 }, (_, i) => ({ label: `Category ${i}`, value: i + 1 }))
const compact = compactGroups(many)
assert.equal(compact.length, 6)
assert.equal(compact.at(-1).label, 'Other')
assert.equal(compact.reduce((sum, row) => sum + row.value, 0), 5050, 'remainder reconciles, even with many categories')
const namedOther = compactGroups([{ label: 'Other', value: 100 }, ...many.slice(0, 7)])
assert.equal(new Set(namedOther.map(row => row.label)).size, namedOther.length, 'real Other category cannot collide with folded remainder')

const shortfall = dashboardVisualModel([], [{ start: '2026-10-01', end: '2026-10-01', income: 100, expense: 150 }])
assert.equal(shortfall.savingsRate, -50, 'negative rate remains explicit')
assert.equal(shortfall.waterfallExpenses.reduce((sum, row) => sum + row.value, 0), 150, 'partial category data falls back to authoritative expense total')
assert.equal(dashboardVisualModel([], []).savingsRate, null, 'zero income has no invented rate')
const correction = dashboardVisualModel([{ from_account_id: 'a', amount: -20 }], [{ start: '2026-10-01', end: '2026-10-01', income: 0, expense: -20 }])
assert.equal(correction.waterfallExpenses[0].value, -20, 'negative adjustments cannot disappear from reconciliation')
assert.equal(dashboardVisualModel([], []).expenseGroups.length, 0, 'no illustrative data in an empty account')
assert.match(arcPath(80, 80, 56, -90, 0), /^M 80 24 A 56 56 0 0 1 136 80$/)
assert.ok(!arcPath(80, 80, 56, 0, 359.99).includes('NaN'))
console.log('Dashboard visual reconciliation, fees, privacy-safe empty data, dates and arc geometry passed')
