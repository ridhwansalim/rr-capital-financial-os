import { loadTransactionReferences } from '../lib/transactionReferenceData'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowDownLeft, ArrowUpRight, CreditCard, History, Loader2, Search, Settings, UserRound, Wallet, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { orderSpotlightResults, parseSpotlightAmount, resolveSpotlightKey, SPOTLIGHT_CATEGORY_ORDER } from '../lib/spotlightSearch'
import { useRecentSearches } from '../hooks/useRecentSearches'

type SearchResult = { id: string; label: string; detail: string; category: string; icon: typeof Search; to: string }
type AccountSearchRow = { id: string; name: string; type: string; institution: string | null; card_network: string | null; last_four: string | null }
type TransactionSearchRow = { id: string; amount: number; description: string | null; created_at: string; contact_id: string | null; tagged_profile_id: string | null }

const shortcuts = [
  { id: 'settings-home', label: 'Settings', detail: 'Workspace preferences', to: '/settings', keywords: 'preferences configuration' },
  { id: 'settings-updates', label: 'App Version & Updates', detail: 'Version and update controls', to: '/settings?tab=updates', keywords: 'apk release version' },
  { id: 'settings-appearance', label: 'Appearance & App Icon', detail: 'Theme, color, and launcher icon', to: '/settings?section=appearance', keywords: 'theme color icon launcher' },
  { id: 'settings-security', label: 'Security & App Lock', detail: 'PIN, biometrics, and auto-lock', to: '/settings?section=security', keywords: 'pin biometric password lock' },
  { id: 'settings-navbar', label: 'Customize navigation shortcuts', detail: 'Choose mobile dock and desktop shortcuts', to: 'action:navbar', keywords: 'navbar navigation mobile desktop dock sidebar shortcuts' },
  { id: 'action-debt', label: 'Add debt / IOU', detail: 'Create a debt request', to: 'action:debt', keywords: 'create request' },
  { id: 'action-transaction', label: 'Add transaction', detail: 'Log income, expense, or transfer', to: 'action:transaction', keywords: 'income expense transfer' },
] as const

export default function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchResult[]>([])
  const [busy, setBusy] = useState(false)
  const [hasSearchError, setHasSearchError] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const dialogRef = useRef<HTMLElement>(null)
  const restoreFocusRef = useRef<HTMLElement | null>(null)
  const navigate = useNavigate()
  const { recentSearches, rememberSearch, clearRecentSearches, refreshRecentSearches } = useRecentSearches()
  const orderedResults = orderSpotlightResults(results)
  const showRecent = query.trim().length === 0 && recentSearches.length > 0
  const optionCount = showRecent ? recentSearches.length : orderedResults.length

  const closeSearch = useCallback(() => {
    rememberSearch(query)
    onClose()
  }, [onClose, query, rememberSearch])

  const restoreSearch = useCallback((term: string) => {
    setQuery(term)
    setResults([])
    setHasSearchError(false)
    setActiveIndex(0)
    setBusy(true)
    inputRef.current?.focus()
  }, [])

  const selectResult = useCallback((result: SearchResult) => {
    closeSearch()
    setQuery('')
    if (result.to.startsWith('action:')) window.dispatchEvent(new CustomEvent('rr:open-quick-action', { detail: result.to.slice(7) }))
    else navigate(result.to)
  }, [navigate, closeSearch])

  useEffect(() => {
    if (!open) return
    refreshRecentSearches()
    restoreFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setQuery('')
    setResults([])
    setHasSearchError(false)
    setActiveIndex(0)
    const frame = requestAnimationFrame(() => inputRef.current?.focus())
    return () => {
      cancelAnimationFrame(frame)
      restoreFocusRef.current?.focus({ preventScroll: true })
      restoreFocusRef.current = null
    }
  }, [open, refreshRecentSearches])

  useEffect(() => {
    if (!open) return
    const listener = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        closeSearch()
        return
      }

      const target = event.target
      if (event.key === 'Tab' && target instanceof Node && dialogRef.current?.contains(target)) {
        const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(
          'input:not([disabled]), button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
        )).filter(element => element.offsetWidth > 0 || element.offsetHeight > 0)
        if (!focusable.length) return
        const first = focusable[0]!
        const last = focusable[focusable.length - 1]!
        if (event.shiftKey && (target === first || target === dialogRef.current)) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && (target === last || target === dialogRef.current)) {
          event.preventDefault()
          first.focus()
        }
        return
      }

      // Keep arrows and Enter scoped to the combobox so the close button keeps
      // its normal keyboard behavior.
      if (target !== inputRef.current) return
      const navigation = resolveSpotlightKey(event.key, activeIndex, optionCount)
      if (!navigation.handled) return
      event.preventDefault()
      if (navigation.command === 'close') closeSearch()
      else if (navigation.command === 'select') {
        if (showRecent) restoreSearch(recentSearches[navigation.index])
        else {
          const selected = orderedResults[navigation.index]
          if (selected) selectResult(selected)
        }
      } else setActiveIndex(navigation.index)
    }
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [activeIndex, closeSearch, open, optionCount, orderedResults, recentSearches, restoreSearch, selectResult, showRecent])

  useEffect(() => {
    const term = query.trim().slice(0, 100)
    if (!open || term.length < 2) {
      setResults([])
      setBusy(false)
      setHasSearchError(false)
      setActiveIndex(0)
      return
    }

    let cancelled = false
    const timer = window.setTimeout(async () => {
      setBusy(true)
      setHasSearchError(false)
      try {
        const pattern = `%${term}%`
        const amount = parseSpotlightAmount(term)
        const lastFour = term.replace(/\D/g, '')
        const accountQueries = [
          supabase.from('accounts').select('id,name,type,institution,card_network,last_four').ilike('name', pattern).limit(8),
          supabase.from('accounts').select('id,name,type,institution,card_network,last_four').ilike('institution', pattern).limit(8),
          supabase.from('accounts').select('id,name,type,institution,card_network,last_four').ilike('card_network', pattern).limit(8),
        ]
        if (lastFour.length === 4 && /^\d{4}$/.test(lastFour)) {
          accountQueries.push(supabase.from('accounts').select('id,name,type,institution,card_network,last_four').eq('last_four', lastFour).limit(8))
        }
        const amountQuery = amount
          ? supabase.from('transactions').select('id,amount,description,created_at,contact_id,tagged_profile_id').eq('amount', amount).order('created_at', { ascending: false }).limit(8)
          : Promise.resolve({ data: [], error: null })

        const [accountResponses, transactionRes, amountRes, contactRes, profileRes, emiRes, chittiRes, obligationDescriptionRes, obligationReasonRes, referenceTags] = await Promise.all([
          Promise.all(accountQueries),
          supabase.from('transactions').select('id,amount,description,created_at,contact_id,tagged_profile_id').ilike('description', pattern).order('created_at', { ascending: false }).limit(8),
          amountQuery,
          supabase.from('contacts').select('id,name').ilike('name', pattern).limit(8),
          supabase.rpc('search_users', { search_term: term }),
          supabase.from('recurring_emis').select('id,name,status').ilike('name', pattern).limit(6),
          supabase.from('chittis').select('id,name,status').ilike('name', pattern).limit(6),
          supabase.from('obligations').select('id,description,reason,status').ilike('description', pattern).limit(6),
          supabase.from('obligations').select('id,description,reason,status').ilike('reason', pattern).limit(6),
          loadTransactionReferences(),
        ])
        if (cancelled) return

        const next: SearchResult[] = []
        const accountRows = new Map<string, AccountSearchRow>()
        for (const response of accountResponses) {
          for (const row of (response.data || []) as AccountSearchRow[]) accountRows.set(row.id, row)
        }
        for (const row of accountRows.values()) {
          const isCard = row.type === 'credit_card' || row.type === 'credit'
          const typeLabel = row.type.replace(/_/g, ' ')
          const detail = isCard
            ? [row.institution, row.card_network, row.last_four ? `\u2022\u2022\u2022\u2022 ${row.last_four}` : 'Credit card'].filter(Boolean).join(' \u00B7 ')
            : [typeLabel, row.institution].filter(Boolean).join(' \u00B7 ')
          next.push({ id: `account:${row.id}`, label: row.name, detail, category: isCard ? 'Credit Cards' : 'Accounts', icon: isCard ? CreditCard : Wallet, to: `/accounts/${row.id}` })
        }
        for (const row of (contactRes.data || []) as Array<{ id: string; name: string }>) next.push({ id: `contact:${row.id}`, label: row.name, detail: 'Contact', category: 'People', icon: UserRound, to: `/customers/${row.id}?kind=contact` })
        for (const row of (profileRes.data || []) as Array<{ id: string; full_name: string | null; username: string | null }>) next.push({ id: `profile:${row.id}`, label: row.full_name || row.username || 'RR Capital member', detail: row.username ? `@${row.username}` : 'Registered profile', category: 'People', icon: UserRound, to: `/customers/${row.id}?kind=profile` })

        for (const row of referenceTags.filter(row => row.name.toLocaleLowerCase().includes(term.toLocaleLowerCase()))) {
          const kind = row.contact_id ? 'contact' : 'profile'; const id = row.contact_id || row.profile_id
          if (id && !next.some(item => item.id === `${kind}:${id}`)) next.push({id:`${kind}:${id}`,label:row.name,detail:'Linked transaction reference',category:'People',icon:UserRound,to:`/customers/${id}?kind=${kind}`})
        }
        const matchingReferenceIds = [...new Set(referenceTags.filter(row => row.name.toLocaleLowerCase().includes(term.toLocaleLowerCase())).map(row => row.transaction_id))].slice(0,50)
        const referenceTransactions = matchingReferenceIds.length ? await supabase.from('transactions').select('id,amount,description,created_at,contact_id,tagged_profile_id').in('id',matchingReferenceIds).order('created_at',{ascending:false}).limit(8) : {data:[]}
        if (cancelled) return
        const matchedTransactions = new Map<string, TransactionSearchRow>()
        for (const row of (transactionRes.data || []) as TransactionSearchRow[]) matchedTransactions.set(row.id, row)
        for (const row of (amountRes.data || []) as TransactionSearchRow[]) matchedTransactions.set(row.id, row)
        for (const row of matchedTransactions.values()) next.push({
          id: `transaction:${row.id}`,
          label: row.description || 'Transaction',
          detail: `\u20B9${Number(row.amount).toLocaleString('en-IN')} \u00B7 Transaction`,
          category: 'Ledger',
          icon: ArrowDownLeft,
          to: row.contact_id ? `/ledger?contact_id=${row.contact_id}` : row.tagged_profile_id ? `/ledger?profile_id=${row.tagged_profile_id}` : '/ledger',
        })
        for (const row of (emiRes.data || []) as Array<{ id: string; name: string; status: string }>) next.push({ id: `emi:${row.id}`, label: row.name, detail: `EMI \u00B7 ${row.status}`, category: 'Commitments', icon: CreditCard, to: '/debts' })
        for (const row of (chittiRes.data || []) as Array<{ id: string; name: string; status: string }>) next.push({ id: `chitti:${row.id}`, label: row.name, detail: `Chitti \u00B7 ${row.status}`, category: 'Commitments', icon: ArrowUpRight, to: '/chittis' })
        const obligations = new Map<string, { id: string; description: string | null; reason: string | null; status: string }>()
        for (const row of [...(obligationDescriptionRes.data || []), ...(obligationReasonRes.data || [])] as Array<{ id: string; description: string | null; reason: string | null; status: string }>) obligations.set(row.id, row)
        for (const row of obligations.values()) next.push({ id: `obligation:${row.id}`, label: row.description || row.reason || 'Debt / IOU', detail: `Debt \u00B7 ${row.status}`, category: 'Commitments', icon: CreditCard, to: '/debts' })

        const normalizedTerm = term.toLocaleLowerCase()
        for (const shortcut of shortcuts) {
          if (`${shortcut.label} ${shortcut.keywords}`.toLocaleLowerCase().includes(normalizedTerm)) {
            next.push({ id: shortcut.id, label: shortcut.label, detail: shortcut.detail, category: 'Shortcuts', icon: Settings, to: shortcut.to })
          }
        }
        setResults(orderSpotlightResults(next).slice(0, 40))
        setActiveIndex(0)
        setHasSearchError([
          ...accountResponses,
          transactionRes, amountRes, contactRes, profileRes, emiRes, chittiRes, obligationDescriptionRes, obligationReasonRes,
        ].some(response => Boolean(response.error)))
      } catch {
        if (!cancelled) {
          setResults([])
          setHasSearchError(true)
        }
      } finally {
        if (!cancelled) setBusy(false)
      }
    }, 240)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [open, query])

  if (!open) return null
  return <div className="fixed inset-0 z-[120] flex items-start justify-center bg-black/55 p-3 pt-[min(12vh,5rem)] backdrop-blur-sm" onMouseDown={event => { if (event.target === event.currentTarget) closeSearch() }}>
    <section ref={dialogRef} role="dialog" aria-modal="true" aria-label="Search RR Capital" tabIndex={-1} className="w-full max-w-2xl overflow-hidden rounded-3xl border border-[var(--line)] bg-[var(--app-panel-strong)] shadow-2xl">
      <div className="flex items-center gap-3 border-b border-[var(--line)] px-4 py-3">
        <Search className="h-5 w-5 shrink-0 text-[var(--brand-primary)]" />
        <input
          ref={inputRef}
          value={query}
          onChange={event => { setQuery(event.target.value.slice(0, 100)); setResults([]); setHasSearchError(false); setActiveIndex(0); setBusy(event.target.value.trim().length >= 2) }}
          placeholder="Search customers, accounts, cards, transactions, settings..."
          role="combobox"
          aria-label="Search people, accounts, transactions, and settings"
          aria-autocomplete="list"
          aria-haspopup="listbox"
          aria-expanded={optionCount > 0}
          aria-controls="rr-spotlight-results"
          aria-activedescendant={optionCount ? `rr-spotlight-${showRecent ? 'recent' : 'option'}-${activeIndex}` : undefined}
          aria-keyshortcuts="Control+K Meta+K"
          maxLength={100}
          className="min-w-0 flex-1 bg-transparent py-2 text-base text-[var(--ink)] outline-none placeholder:text-[var(--muted)]"
        />
        {busy && <Loader2 className="h-4 w-4 animate-spin text-[var(--muted)]" aria-label="Searching" />}
        <button type="button" onClick={closeSearch} aria-label="Close search" className="rounded-full p-2 text-[var(--muted)] hover:bg-[var(--surface)]"><X className="h-4 w-4" /></button>
      </div>
      {showRecent && <div className="flex items-center justify-between gap-3 px-5 pt-3"><p className="text-[10px] font-bold uppercase tracking-widest text-[var(--muted)]">Recent searches</p><button type="button" onClick={() => { clearRecentSearches(); setActiveIndex(0) }} className="min-h-8 rounded-lg px-2 text-xs text-[var(--muted)] hover:bg-[var(--surface)]">Clear history</button></div>}
      <div id="rr-spotlight-results" role="listbox" aria-label="Search results" aria-busy={busy} className="rr-menu-surface max-h-[min(65dvh,34rem)] overflow-y-auto p-2">
        {showRecent ? recentSearches.map((term, index) => <div key={term} id={`rr-spotlight-recent-${index}`} role="option" aria-selected={index === activeIndex} aria-label={`Search again for ${term}`} tabIndex={-1} onMouseDown={event => event.preventDefault()} onMouseEnter={() => setActiveIndex(index)} onClick={() => restoreSearch(term)} className={`flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left ${index === activeIndex ? 'bg-[var(--brand-primary)]/12 ring-1 ring-[var(--brand-primary)]/25' : 'hover:bg-[var(--surface)]'}`}><History className="h-4 w-4 shrink-0 text-[var(--muted)]" /><span className="min-w-0 flex-1 truncate text-sm font-semibold text-[var(--ink)]">{term}</span><span aria-hidden="true" className="text-[10px] text-[var(--muted)]">↵</span></div>) : query.trim().length < 2 ? <p className="px-3 py-6 text-center text-sm text-[var(--muted)]">Search customers, accounts, credit cards, transactions, EMIs, chittis, and settings.</p> : orderedResults.length === 0 && !busy ? <p className="px-3 py-6 text-center text-sm text-[var(--muted)]">{hasSearchError ? 'Some searches are unavailable right now. Try again shortly.' : 'No matches. Try another name, card detail, or description.'}</p> : SPOTLIGHT_CATEGORY_ORDER.map(category => {
          const rows = orderedResults.filter(result => result.category === category)
          if (!rows.length) return null
          return <div key={category} className="mb-2">
            <p className="px-3 pb-1 pt-2 text-[10px] font-bold uppercase tracking-[.16em] text-[var(--muted)]">{category}</p>
            {rows.map(result => {
              const Icon = result.icon
              const index = orderedResults.indexOf(result)
              return <div
                key={`${category}-${result.id}`}
                id={`rr-spotlight-option-${index}`}
                role="option"
                aria-selected={index === activeIndex}
                aria-label={`${result.label}. ${result.detail}`}
                tabIndex={-1}
                onMouseDown={event => event.preventDefault()}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => selectResult(result)}
                className={`flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left ${index === activeIndex ? 'bg-[var(--brand-primary)]/12 ring-1 ring-[var(--brand-primary)]/25' : 'hover:bg-[var(--surface)]'}`}
              >
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--surface)] text-[var(--brand-primary)]"><Icon className="h-4 w-4" /></span>
                <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-[var(--ink)]">{result.label}</span><span className="block truncate text-xs text-[var(--muted)]">{result.detail}</span></span>
                <span aria-hidden="true" className="text-[10px] text-[var(--muted)]">\u21B5</span>
              </div>
            })}
          </div>
        })}
      </div>
      {hasSearchError && orderedResults.length > 0 && <p role="status" className="border-t border-[var(--line)] px-4 py-2 text-xs text-amber-300">Some result categories could not be loaded.</p>}
      <div id="rr-spotlight-keyboard-help" className="flex items-center justify-between border-t border-[var(--line)] px-4 py-2 text-[10px] text-[var(--muted)]"><span>\u2191\u2193 Navigate \u00B7 Enter Open \u00B7 Esc Close</span><span>Ctrl K / \u2318 K</span></div>
    </section>
  </div>
}
