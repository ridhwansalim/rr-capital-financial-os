export function formatINR(amount: number, fractionDigits = 2): string {
  const value = Number(amount)
  const sign = value < 0 ? '-' : ''
  const formatted = Math.abs(value).toLocaleString('en-IN', {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  })
  return `${sign}₹${formatted}`
}
