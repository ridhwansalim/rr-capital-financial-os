import { ROUTE_REGISTRY } from './routeRegistry.ts'
import { searchSettings, settingsCategoryLabels, settingsSearchUrl } from './settingsSearch.ts'
import { Search } from 'lucide-react'

export type PlatformSearchItem = { id: string; label: string; detail: string; to: string; icon: typeof Search }

// Public vocabulary only. Financial names and values stay in the owner-scoped
// record search; nothing here contains a user's private data.
const aliases: Record<string, string> = {
  '/adviser': 'adviser advisor advice ai assistant chat chatgpt claude gemini grok financial freedom independence retirement wealth plan money improve finances buy buying product price history alternatives affordability research',
  '/': 'home overview bank360 my360 bank 360 my 360 data visual visuals visualization charts graphs net worth liquidity commitments cash flow cashflow income expenses money trend gauge resilience allocation daily activity',
  '/ledger': 'transactions entries payments spending expenses income transfer transfers history statement receipt merchant payee fee processing category categories tags references money sent received',
  '/calendar': 'dates agenda upcoming due overdue bills reminders schedules scheduled installments instalments recurring emi monthly',
  '/chittis': 'chitty chit kuri committee auction prize dividend installment instalment subscription passbook',
  '/debts': 'debt debts loan loans borrow borrowed borrowing lend lent lending iou ious p2p peer friends family settle settlement repay repayment split bill groups receivable payable adjustment offset netting escrow',
  '/accounts': 'bank banks wallet wallets cash checking current savings credit card cards debit pay later bnpl balance balances opening institution shared limit pool',
  '/vaults': 'vault vaults pot pots goals goal savings save saving reserve reserved emergency fund target targets contribution contributions withdraw withdrawal',
  '/contacts': 'people person friend friends family families cousin cousins colleague colleagues counterparty counterparties directory contact phone username registered connected profile',
  '/offline': 'offline internet connection sync synchronize unsent retry outbox failed queued pending conflict',
  '/reports': 'analytics analysis report reports statistics insights income expense spending categories breakdown summary export trends cashflow cash flow',
  '/financial-health': 'health wellness score resilience emergency runway debt income financial fitness risk',
  '/budgets': 'budget budgets envelope envelopes limit cap spending allowance discipline remaining overspend',
  '/calculators': 'calculator calculate emi interest compound compounding loan amortization prepayment payoff chitti auction simulation',
  '/shopping-lists': 'shopping groceries grocery checklist cart purchase purchases items buy bought list',
  '/notifications': 'notification notifications bell alerts approvals approve requests review parsed sms bank messages suggestions settlement confirmations unread history priority preferences',
  '/settings': 'settings preferences configuration customize customise account profile appearance security integrations updates',
}

export function normalizeSearch(value: string) {
  return value.normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}
export function matchesSearch(text: string, query: string) {
  const terms = normalizeSearch(query).split(' ').filter(Boolean)
  const normalized = normalizeSearch(text)
  return terms.length > 0 && terms.every(term => normalized.includes(term))
}

export function transactionSearchType(query: string): 'expense' | 'income' | 'transfer' | null {
  const term = normalizeSearch(query)
  if (['expense', 'expenses', 'spending', 'spent'].includes(term)) return 'expense'
  if (['income', 'earnings', 'earned'].includes(term)) return 'income'
  if (['transfer', 'transfers'].includes(term)) return 'transfer'
  return null
}
const pages = ROUTE_REGISTRY.filter(route => !route.path.includes(':') && (!route.utility || route.path === '/notifications')).map(route => ({
  route, text: normalizeSearch(`${route.title} ${route.path} ${route.slots.join(' ')} ${aliases[route.path] || ''}`),
}))
const actions = [
  { key: 'expense', label: 'New transaction', keywords: 'add new record log transaction income expense payment entry transfer money', to: '/?widgetAction=expense' },
  { key: 'split', label: 'Split a bill', keywords: 'add new split bill equal exact percent percentage share group dinner', to: '/?widgetAction=split' },
  { key: 'debt', label: 'Track P2P debt', keywords: 'add new record debt iou lend lent borrow borrowed loan person friend', to: '/?widgetAction=debt' },
]

export function searchPlatform(query: string, flags: Partial<Record<string, boolean>> = {}, native = false): PlatformSearchItem[] {
  if (!normalizeSearch(query)) return []
  const result: PlatformSearchItem[] = []
  for (const { route, text } of pages) {
    if (route.optionalFeature && !flags[route.optionalFeature]) continue
    if (matchesSearch(text, query)) result.push({ id: `route:${route.path}`, label: route.title, detail: 'Go to page', to: route.path, icon: route.icon })
  }
  for (const item of actions) {
    if (matchesSearch(`${item.label} ${item.keywords}`, query)) result.push({ id: `route:action:${item.key}`, label: item.label, detail: 'Open form', to: item.to, icon: Search })
  }
  for (const item of searchSettings(query, native)) result.push({ id: `settings:${item.target || item.title}:${item.title}`, label: item.title, detail: `Settings · ${settingsCategoryLabels[item.category]}`, to: settingsSearchUrl(item), icon: Search })
  // Literal titles lead broad vocabulary matches. Stable ties preserve groups.
  const score = (item: PlatformSearchItem) => normalizeSearch(item.label) === normalizeSearch(query) ? 0 : matchesSearch(item.label, query) ? 1 : item.id.startsWith('settings:') ? 2 : 3
  return result.sort((a, b) => score(a) - score(b))
}

/** Bounded, memory-only matches learned from this owner's authorized responses. */
export function createSearchRecordIndex<T extends { id: string; label: string; detail: string }>(maxEntries = 500, ttlMs = 60_000, now = Date.now) {
  const rows = new Map<string, { item: T; expiresAt: number }>()
  return {
    add(items: T[]) {
      for (const item of items) { rows.delete(item.id); rows.set(item.id, { item, expiresAt: now() + ttlMs }) }
      while (rows.size > maxEntries) rows.delete(rows.keys().next().value!)
    },
    search(query: string) {
      const matches: T[] = []
      for (const [id, row] of rows) {
        if (row.expiresAt <= now()) { rows.delete(id); continue }
        if (matchesSearch(`${row.item.label} ${row.item.detail}`, query)) matches.push(row.item)
      }
      return matches
    },
    clear() { rows.clear() },
  }
}
