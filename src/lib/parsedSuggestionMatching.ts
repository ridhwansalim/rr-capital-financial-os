import type { ParsedSuggestion } from './parsedTransactionSuggestions'

const label = (value: string) => value.toLocaleLowerCase().replace(/[^a-z0-9]/g, '')
const named = (value: string) => !['', 'bankcredit', 'cardbankexpense'].includes(label(value))
function compatible(a: ParsedSuggestion, b: ParsedSuggestion) {
  if (a.ownerId !== b.ownerId || a.direction !== b.direction || Math.round(a.amount * 100) !== Math.round(b.amount * 100)) return false
  if (a.bank && b.bank && label(a.bank) !== label(b.bank)) return false
  if (a.accountSuffix && b.accountSuffix) {
    const digits = Math.min(a.accountSuffix.length, b.accountSuffix.length)
    if (a.accountSuffix.slice(-digits) !== b.accountSuffix.slice(-digits)) return false
  }
  return !(a.transactionReference && b.transactionReference && a.transactionReference !== b.transactionReference)
}
function confident(a: ParsedSuggestion, b: ParsedSuggestion) {
  if (!compatible(a, b)) return false
  const elapsed = Math.abs(a.receivedAt - b.receivedAt)
  if (a.transactionReference && b.transactionReference) return elapsed <= 7 * 86_400_000
  if (a.messageFingerprint && a.messageFingerprint === b.messageFingerprint) return elapsed <= 600_000
  if (elapsed > 120_000 || a.sources.some(source => b.sources.includes(source))) return false
  if (named(a.description) && named(b.description) && label(a.description) !== label(b.description)) return false
  return Boolean((a.accountSuffix && b.accountSuffix) || (a.bank && b.bank)
    || (named(a.description) && named(b.description) && label(a.description) === label(b.description)))
}

/** Deduplicate the offline preview too; the account remains authoritative once connected. */
export function mergeLocalSuggestionPreview(items: ParsedSuggestion[]): ParsedSuggestion[] {
  const groups: ParsedSuggestion[] = []
  for (const item of [...items].sort((a, b) => a.receivedAt - b.receivedAt || a.candidateKey.localeCompare(b.candidateKey))) {
    const matches = groups.filter(group => confident(group, item))
    if (matches.length !== 1) { groups.push(item); continue }
    const match = matches[0]
    const merged = { ...match, sources: [...new Set([...match.sources, ...item.sources])],
      bank: match.bank || item.bank, accountSuffix: match.accountSuffix || item.accountSuffix,
      description: named(match.description) ? match.description : item.description }
    groups[groups.indexOf(match)] = merged
  }
  return groups.sort((a, b) => b.receivedAt - a.receivedAt)
}

/** Offer a comparison for ambiguous nearby records, including repeated notifications. */
export function possibleDuplicate(item: ParsedSuggestion, items: ParsedSuggestion[]): ParsedSuggestion | undefined {
  return items.find(other => other.candidateKey !== item.candidateKey && compatible(item, other)
    && Math.abs(item.receivedAt - other.receivedAt) <= 120_000
    && (item.receivedAt > other.receivedAt || (item.receivedAt === other.receivedAt && item.candidateKey > other.candidateKey)))
}
