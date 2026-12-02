export type SpotlightNavigationCommand = 'close' | 'select'

export interface SpotlightCategoryResult {
  category: string
}

export const SPOTLIGHT_CATEGORY_ORDER = [
  'Shortcuts',
  'People',
  'Credit Cards',
  'Accounts',
  'Ledger',
  'Commitments',
] as const

/** Keep keyboard order identical to the category order rendered in the palette. */
export function orderSpotlightResults<T extends SpotlightCategoryResult>(results: readonly T[]): T[] {
  return SPOTLIGHT_CATEGORY_ORDER.flatMap(category => results.filter(result => result.category === category))
}

export interface SpotlightKeyResult {
  handled: boolean
  index: number
  command?: SpotlightNavigationCommand
}

/** Resolve the active option for the common combobox navigation keys. */
export function resolveSpotlightKey(key: string, activeIndex: number, resultCount: number): SpotlightKeyResult {
  const lastIndex = Math.max(0, resultCount - 1)
  const currentIndex = Math.min(Math.max(activeIndex, 0), lastIndex)

  if (key === 'Escape') return { handled: true, index: currentIndex, command: 'close' }
  if (resultCount < 1) return { handled: false, index: 0 }
  if (key === 'ArrowDown') return { handled: true, index: Math.min(currentIndex + 1, lastIndex) }
  if (key === 'ArrowUp') return { handled: true, index: Math.max(currentIndex - 1, 0) }
  if (key === 'Home') return { handled: true, index: 0 }
  if (key === 'End') return { handled: true, index: lastIndex }
  if (key === 'PageDown') return { handled: true, index: Math.min(currentIndex + 5, lastIndex) }
  if (key === 'PageUp') return { handled: true, index: Math.max(currentIndex - 5, 0) }
  if (key === 'Enter') return { handled: true, index: currentIndex, command: 'select' }
  return { handled: false, index: currentIndex }
}

/** Parse a numeric search as an exact transaction amount, including INR input. */
export function parseSpotlightAmount(term: string): number | null {
  const normalized = term.trim().replace(/[\s,\u20B9]/g, '')
  if (!normalized || !/^\d+(?:\.\d{1,2})?$/.test(normalized)) return null
  const amount = Number(normalized)
  return Number.isFinite(amount) && amount > 0 ? amount : null
}
