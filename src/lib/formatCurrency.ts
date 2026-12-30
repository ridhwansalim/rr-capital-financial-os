const formatters = new Map<string, Intl.NumberFormat>()

/** Same text as toLocaleString('en-IN'), without building a new formatter for every amount and animation frame. */
export function formatIndianNumber(value: number, minimumFractionDigits = 2, maximumFractionDigits = minimumFractionDigits): string {
  const key = `${minimumFractionDigits}:${maximumFractionDigits}`
  let formatter = formatters.get(key)
  if (!formatter) {
    formatter = new Intl.NumberFormat('en-IN', { minimumFractionDigits, maximumFractionDigits })
    formatters.set(key, formatter)
  }
  return formatter.format(value)
}

export function formatINR(amount: number, fractionDigits = 2): string {
  const value = Number(amount)
  const sign = value < 0 ? '-' : ''
  const formatted = formatIndianNumber(Math.abs(value), fractionDigits)
  return `${sign}₹${formatted}`
}
