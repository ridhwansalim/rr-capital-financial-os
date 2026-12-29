// Recurring installment plans: any enough-of-five of total, monthly amount, number of months,
// start date and end date determine the rest. Installments fall on the start day each month
// (clamped to the month's length), and only those due on or before the end date count, matching
// private.installment_count_through_date in the database. Every installment is the same amount, so
// the repayments can exceed the total (the principal) when the loan carries interest.

export type EmiPlanInput = {
  total?: number | null
  monthly?: number | null
  months?: number | null
  start?: string | null
  end?: string | null
}

export type EmiPlan = {
  total: number
  monthly: number
  months: number
  start: string
  end: string
  repayable: number
  interest: number
}

export type EmiPlanResult = { ok: true; plan: EmiPlan } | { ok: false; message: string }

const money = (value: number) => Math.round(value * 100) / 100
const pad = (value: number) => String(value).padStart(2, '0')
const isDate = (value: string | null | undefined): value is string => !!value && /^\d{4}-\d{2}-\d{2}$/.test(value)
const monthIndex = (value: string) => {
  const [year, month] = value.split('-').map(Number)
  return year * 12 + month - 1
}
const dayOf = (value: string) => Number(value.split('-')[2])
const number = (value: number | null | undefined) => (value == null || !Number.isFinite(value) ? null : value)

// The date on the given day of a month index (0 = January of year 0), clamped to the month's length.
const dateAt = (index: number, day: number) => {
  const year = Math.floor(index / 12)
  const month = (index % 12) + 1
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return `${year}-${pad(month)}-${pad(Math.min(day, lastDay))}`
}

export const addInstallmentMonths = (start: string, count: number) => dateAt(monthIndex(start) + count, dayOf(start))

// Installments due from the start date up to and including the end date.
const installmentsThrough = (start: string, end: string) => {
  const span = monthIndex(end) - monthIndex(start)
  return addInstallmentMonths(start, span) > end ? span : span + 1
}

// The most that rounding the monthly amount to paise can move the sum of the installments.
const roundingSlack = (months: number) => months * 0.005 + 1e-6

const fail = (message: string): EmiPlanResult => ({ ok: false, message })

export const solveEmiPlan = (input: EmiPlanInput): EmiPlanResult => {
  let total = number(input.total)
  let monthly = number(input.monthly)
  let months = number(input.months)
  let start = isDate(input.start) ? input.start : null
  let end = isDate(input.end) ? input.end : null

  if (total !== null && total <= 0) return fail('The total amount must be more than zero.')
  if (monthly !== null && monthly <= 0) return fail('The monthly amount must be more than zero.')
  const monthsMessage = 'The number of months must be a whole number from 1 to 600.'
  if (months !== null && (!Number.isInteger(months) || months < 1 || months > 600)) return fail(monthsMessage)
  if (start && end && end < start) return fail('The end date is before the start date.')

  // Fill what the known values determine. A few passes cover every chain of dependencies.
  for (let pass = 0; pass < 3; pass++) {
    if (start && end && months === null) months = installmentsThrough(start, end)
    if (start && months !== null && end === null) end = addInstallmentMonths(start, months - 1)
    if (end && months !== null && start === null) start = dateAt(monthIndex(end) - (months - 1), dayOf(end))
    if (total !== null && monthly !== null && months === null) {
      const count = Math.round(total / monthly)
      if (count < 1 || Math.abs(total - monthly * count) > roundingSlack(count)) {
        return fail('The monthly amount does not divide the principal evenly. Enter the number of months.')
      }
      months = count
    }
    if (monthly !== null && months !== null && total === null) total = money(monthly * months)
    if (total !== null && months !== null && monthly === null) monthly = money(total / months)
  }

  if (months !== null && months > 600) return fail(monthsMessage)
  if (monthly !== null && monthly <= 0) return fail('The monthly amount must be more than zero.')
  if (start === null && end === null) return fail('Enter a start date or an end date.')
  if (start && end && months !== null && months !== installmentsThrough(start, end)) {
    return fail(`The start and end dates cover ${installmentsThrough(start, end)} months, but the months field says ${months}. Change one of them.`)
  }
  if (months === null) return fail('Enter the number of months, or the total and monthly amounts.')
  if (total === null && monthly === null) return fail('Enter the total amount or the monthly amount.')
  if (total === null || monthly === null || start === null || end === null) return fail('Enter a little more so the plan can be calculated.')

  const repayable = money(monthly * months)
  const difference = money(repayable - total)
  if (difference < -roundingSlack(months)) return fail('The installments add up to less than the principal. Increase the monthly amount or the number of months.')
  const interest = difference > roundingSlack(months) ? difference : 0

  return { ok: true, plan: { total: money(total), monthly, months, start, end, repayable, interest } }
}
