import { formatIndiaDateInputValue } from './financeDate'

// A split bill as the server returns it, used to reopen the Split a Bill form for editing.
export type SplitPrefillRow = {
  description: string
  occurred_at: string
  total: number | string
  accountId: string | null
  funding: { accountId: string; amount: number | string }[] | null
  participants: { kind: 'profile' | 'contact'; id: string; name: string; amount: number | string }[]
}

export type SplitPrefill = {
  description: string
  date: string
  total: number
  accountId: string | null
  funding: { accountId: string; amount: number }[] | null
  participants: { kind: 'profile' | 'contact'; id: string; name: string; amount: number }[]
}

export function toSplitPrefill(row: SplitPrefillRow): SplitPrefill {
  return {
    description: row.description,
    date: formatIndiaDateInputValue(row.occurred_at),
    total: Number(row.total),
    accountId: row.accountId,
    funding: row.funding ? row.funding.map(line => ({ accountId: line.accountId, amount: Number(line.amount) })) : null,
    participants: row.participants.map(person => ({ ...person, amount: Number(person.amount) })),
  }
}
