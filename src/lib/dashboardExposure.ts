export type ExposureFilter = 'all' | 'receivable' | 'payable'

/** Gross directional balances must not be replaced by net when filtering. */
export function selectExposure<T extends { receivable: number; payable: number; net: number }>(parties: T[], filter: ExposureFilter) {
  return parties.map(party => ({
    ...party,
    displayedBalance: filter === 'receivable' ? party.receivable : filter === 'payable' ? -party.payable : party.net,
  })).filter(party => filter === 'all' || (filter === 'receivable' ? party.receivable > 0 : party.payable > 0))
    .sort((a, b) => Math.abs(b.displayedBalance) - Math.abs(a.displayedBalance))
}
