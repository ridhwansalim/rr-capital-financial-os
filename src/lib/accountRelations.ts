export function sharedCreditAvailable(limit: number, balances: number[]): number {
  const outstanding = balances.reduce((sum, balance) => sum + Math.max(0, -Number(balance || 0)), 0)
  return Number(limit || 0) - outstanding
}

export function balanceAdjustmentTransaction(amount: number) {
  const rounded = Math.round(Number(amount) * 100) / 100
  if (!Number.isFinite(rounded) || rounded === 0) return null
  return { amount: Math.abs(rounded), fromAccount: rounded < 0, toAccount: rounded > 0 }
}
