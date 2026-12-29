import assert from 'node:assert/strict'
import { addInstallmentMonths, solveEmiPlan } from '../../src/lib/emiPlan.ts'

const ok = (input) => {
  const result = solveEmiPlan(input)
  assert.equal(result.ok, true, result.ok ? '' : result.message)
  return result.plan
}
const fails = (input, pattern) => {
  const result = solveEmiPlan(input)
  assert.equal(result.ok, false, 'expected a failure')
  assert.match(result.message, pattern)
}

// Total and both dates give the monthly amount and months.
let plan = ok({ total: 60000, start: '2026-08-08', end: '2027-07-08' })
assert.equal(plan.months, 12)
assert.equal(plan.monthly, 5000)
assert.equal(plan.repayable, 60000)
assert.equal(plan.interest, 0)

// Total, monthly and start give the months and the end date.
plan = ok({ total: 60000, monthly: 5000, start: '2026-08-08' })
assert.equal(plan.months, 12)
assert.equal(plan.end, '2027-07-08')

// Total, months and start give the monthly amount and the end date.
plan = ok({ total: 60000, months: 12, start: '2026-08-08' })
assert.equal(plan.monthly, 5000)
assert.equal(plan.end, '2027-07-08')

// Total, months and end give the monthly amount and the start date.
plan = ok({ total: 60000, months: 12, end: '2027-07-08' })
assert.equal(plan.monthly, 5000)
assert.equal(plan.start, '2026-08-08')

// Total, monthly and end give the months and the start date.
plan = ok({ total: 60000, monthly: 5000, end: '2027-07-08' })
assert.equal(plan.months, 12)
assert.equal(plan.start, '2026-08-08')

// Monthly, months and start give the total and the end date.
plan = ok({ monthly: 5000, months: 12, start: '2026-08-08' })
assert.equal(plan.total, 60000)
assert.equal(plan.end, '2027-07-08')

// Monthly, months and end give the total and the start date.
plan = ok({ monthly: 5000, months: 12, end: '2027-07-08' })
assert.equal(plan.total, 60000)
assert.equal(plan.start, '2026-08-08')

// Monthly, start and end give the months and the total.
plan = ok({ monthly: 5000, start: '2026-08-08', end: '2027-07-08' })
assert.equal(plan.months, 12)
assert.equal(plan.total, 60000)

// Loans with interest repay more than the principal.
for (const extra of [{ months: 12 }, { end: '2027-07-08' }]) {
  plan = ok({ total: 60000, monthly: 5500, start: '2026-08-08', ...extra })
  assert.equal(plan.total, 60000)
  assert.equal(plan.months, 12)
  assert.equal(plan.end, '2027-07-08')
  assert.equal(plan.repayable, 66000)
  assert.equal(plan.interest, 6000)
}

// Every installment is the same amount, so an uneven split needs the months rather than a guess.
fails({ total: 60000, monthly: 5500, start: '2026-08-08' }, /number of months/)
fails({ total: 10000, monthly: 3000, start: '2026-08-08' }, /number of months/)
plan = ok({ total: 10000, monthly: 3000, months: 4, start: '2026-08-08' })
assert.equal(plan.repayable, 12000)

// Monthly amounts round to paise.
plan = ok({ total: 1000, months: 3, start: '2026-08-08' })
assert.equal(plan.monthly, 333.33)
assert.equal(plan.repayable, 999.99)
assert.equal(plan.interest, 0)
plan = ok({ total: 2000, months: 3, start: '2026-08-08' })
assert.equal(plan.repayable, 2000.01)
assert.equal(plan.interest, 0)
plan = ok({ total: 1000, monthly: 333.33, start: '2026-08-08' })
assert.equal(plan.months, 3)

// Due dates clamp to the length of the month, as the schedule does.
assert.equal(addInstallmentMonths('2026-01-31', 1), '2026-02-28')
plan = ok({ monthly: 500, months: 2, start: '2026-01-31' })
assert.equal(plan.end, '2026-02-28')

// Like the database, count an installment only when it is due on or before the end date.
plan = ok({ monthly: 500, start: '2026-08-20', end: '2026-10-05' })
assert.equal(plan.months, 2)
assert.equal(plan.repayable, 1000)
assert.equal(ok({ monthly: 500, start: '2026-01-31', end: '2026-02-28' }).months, 2)
assert.equal(ok({ monthly: 500, start: '2026-01-31', end: '2026-02-27' }).months, 1)
assert.equal(ok({ monthly: 500, start: '2026-08-20', end: '2026-08-20' }).months, 1)

// Not enough information.
fails({ months: 12, start: '2026-08-08' }, /total amount or the monthly amount/)
fails({ total: 60000, monthly: 5000, months: 12 }, /start date or an end date/)

// Conflicts and impossible values.
fails({ total: 60000, start: '2026-08-08', end: '2027-07-08', months: 10 }, /cover 12 months, but the months field says 10/)
fails({ total: 60000, monthly: 1000, months: 12, start: '2026-08-08' }, /less than the principal/)
fails({ total: 60000, start: '2027-07-08', end: '2026-08-08' }, /before the start date/)
fails({ monthly: 500, start: '2026-08-20', end: '2026-08-05' }, /before the start date/)
fails({ total: 1, months: 300, start: '2026-08-08' }, /monthly amount must be more than zero/)
fails({ total: 100000, monthly: 1, start: '2026-08-08' }, /1 to 600/)
fails({ monthly: 500, start: '2026-08-08', end: '2099-08-08' }, /1 to 600/)
fails({ total: 60000, monthly: 5000, months: 2.5, start: '2026-08-08' }, /whole number/)
fails({ total: -5, monthly: 5000, start: '2026-08-08' }, /more than zero/)

console.log('emi_plan tests passed')
