import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowDownLeft, ArrowUpRight, CreditCard, Loader2, Search, Settings, UserRound, Wallet, X } from 'lucide-react'
import { supabase } from '../lib/supabase'

type SearchResult = { id: string; label: string; detail: string; category: string; icon: typeof Search; to: string }

export default function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchResult[]>([])
  const [busy, setBusy] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const navigate = useNavigate()

  const selectResult = useCallback((result: SearchResult) => {
    onClose()
    setQuery('')
    if (result.to.startsWith('action:')) window.dispatchEvent(new CustomEvent('rr:open-quick-action', { detail: result.to.slice(7) }))
    else navigate(result.to)
  }, [navigate, onClose])

  useEffect(() => {
    if (!open) return
    setQuery('')
    setResults([])
    setActiveIndex(0)
    const frame = requestAnimationFrame(() => inputRef.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [open])

  useEffect(() => {
    if (!open) return
    const listener = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
      if (event.key === 'ArrowDown') { event.preventDefault(); setActiveIndex(value => Math.min(value + 1, results.length - 1)) }
      if (event.key === 'ArrowUp') { event.preventDefault(); setActiveIndex(value => Math.max(value - 1, 0)) }
      if (event.key === 'Enter' && results[activeIndex]) { event.preventDefault(); selectResult(results[activeIndex]) }
    }
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [open, onClose, results, activeIndex, selectResult])

  useEffect(() => {
    const term = query.trim()
    if (!open || term.length < 2) { setResults([]); setBusy(false); return }
    let cancelled = false
    const timer = window.setTimeout(async () => {
      setBusy(true)
      try {
        const normalizedAmount = Number(term.replace(/[₹,\s]/g, ''))
        const amountQuery = Number.isFinite(normalizedAmount) && normalizedAmount > 0
          ? supabase.from('transactions').select('id,amount,description,created_at,contact_id,tagged_profile_id').eq('amount', normalizedAmount).order('created_at', { ascending: false }).limit(5)
          : Promise.resolve({ data: [], error: null })
        const [accountRes, transactionRes, amountRes, contactRes, profileRes, emiRes, chittiRes, debtRes] = await Promise.all([
          supabase.from('accounts').select('id,name,type').ilike('name', `%${term}%`).limit(5),
          supabase.from('transactions').select('id,amount,description,created_at,contact_id,tagged_profile_id').ilike('description', `%${term}%`).order('created_at', { ascending: false }).limit(5),
          amountQuery,
          supabase.from('contacts').select('id,name').ilike('name', `%${term}%`).limit(5),
          supabase.rpc('search_users', { search_term: term }),
          supabase.from('recurring_emis').select('id,name,status').ilike('name', `%${term}%`).limit(4),
          supabase.from('chittis').select('id,name,status').ilike('name', `%${term}%`).limit(4),
          supabase.from('obligations').select('id,description,reason,status').or(`description.ilike.%${term}%,reason.ilike.%${term}%`).limit(4),
        ])
        if (cancelled) return
        const next: SearchResult[] = []
        for (const row of accountRes.data || []) next.push({ id: row.id, label: row.name, detail: `${row.type.replace('_', ' ')} account`, category: 'Accounts', icon: Wallet, to: `/accounts/${row.id}` })
        for (const row of contactRes.data || []) next.push({ id: row.id, label: row.name, detail: 'Contact', category: 'People', icon: UserRound, to: `/customers/${row.id}?kind=contact` })
        for (const row of (profileRes.data || []) as Array<{ id: string; full_name: string | null; username: string | null }>) next.push({ id: row.id, label: row.full_name || row.username || 'RR Capital member', detail: row.username ? `@${row.username}` : 'Registered profile', category: 'People', icon: UserRound, to: `/customers/${row.id}?kind=profile` })
        const matchedTransactions = new Map((transactionRes.data || []).map(row => [row.id, row]))
        for (const row of amountRes.data || []) matchedTransactions.set(row.id, row)
        for (const row of matchedTransactions.values()) next.push({ id: row.id, label: row.description || 'Transaction', detail: `₹${Number(row.amount).toLocaleString('en-IN')} · Transaction`, category: 'Ledger', icon: ArrowDownLeft, to: row.contact_id ? `/ledger?contact_id=${row.contact_id}` : row.tagged_profile_id ? `/ledger?profile_id=${row.tagged_profile_id}` : '/ledger' })
        for (const row of emiRes.data || []) next.push({ id: row.id, label: row.name, detail: `EMI · ${row.status}`, category: 'Commitments', icon: CreditCard, to: '/debts' })
        for (const row of chittiRes.data || []) next.push({ id: row.id, label: row.name, detail: `Chitti · ${row.status}`, category: 'Commitments', icon: ArrowUpRight, to: '/chittis' })
        for (const row of debtRes.data || []) next.push({ id: row.id, label: row.description || row.reason || 'Debt / IOU', detail: `Debt · ${row.status}`, category: 'Commitments', icon: CreditCard, to: '/debts' })
        const shortcuts = [
          ['Settings', '/settings', 'Workspace preferences'], ['App updates', '/settings?tab=updates', 'Version and update controls'],
          ['Add debt / IOU', 'action:debt', 'Create a debt request'], ['Add transaction', 'action:transaction', 'Log income, expense, or transfer'], ['Export data', '/settings?tab=export', 'Data tools'],
        ] as const
        for (const [label, to, detail] of shortcuts) if (label.toLowerCase().includes(term.toLowerCase())) next.push({ id: to, label, detail, category: 'Shortcuts', icon: Settings, to })
        setResults(next.slice(0, 24))
        setActiveIndex(0)
      } catch {
        if (!cancelled) setResults([])
      } finally { if (!cancelled) setBusy(false) }
    }, 240)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [open, query])

  if (!open) return null
  const ordered = ['Shortcuts', 'People', 'Accounts', 'Ledger', 'Commitments']
  return <div className="fixed inset-0 z-[120] flex items-start justify-center bg-black/55 p-3 pt-[min(12vh,5rem)] backdrop-blur-sm" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
    <section role="dialog" aria-modal="true" aria-label="Search RR Capital" className="w-full max-w-2xl overflow-hidden rounded-3xl border border-[var(--line)] bg-[var(--app-panel-strong)] shadow-2xl">
      <div className="flex items-center gap-3 border-b border-[var(--line)] px-4 py-3">
        <Search className="h-5 w-5 shrink-0 text-[var(--brand-primary)]" />
        <input ref={inputRef} value={query} onChange={event => setQuery(event.target.value)} placeholder="Search people, accounts, transactions, settings…" className="min-w-0 flex-1 bg-transparent py-2 text-base text-[var(--ink)] outline-none placeholder:text-[var(--muted)]" />
        {busy && <Loader2 className="h-4 w-4 animate-spin text-[var(--muted)]" />}
        <button type="button" onClick={onClose} aria-label="Close search" className="rounded-full p-2 text-[var(--muted)] hover:bg-[var(--surface)]"><X className="h-4 w-4" /></button>
      </div>
      <div className="max-h-[min(65dvh,34rem)] overflow-y-auto p-2">
        {query.trim().length < 2 ? <p className="px-3 py-6 text-center text-sm text-[var(--muted)]">Search customers, accounts, transactions, EMIs, chittis, and settings.</p> : results.length === 0 && !busy ? <p className="px-3 py-6 text-center text-sm text-[var(--muted)]">No matches. Try another name or description.</p> : ordered.map(category => {
          const rows = results.filter(result => result.category === category)
          if (!rows.length) return null
          return <div key={category} className="mb-2">
            <p className="px-3 pb-1 pt-2 text-[10px] font-bold uppercase tracking-[.16em] text-[var(--muted)]">{category}</p>
            {rows.map(result => { const Icon = result.icon; const index = results.indexOf(result); return <button key={`${category}-${result.id}`} type="button" onMouseEnter={() => setActiveIndex(index)} onClick={() => selectResult(result)} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left ${index === activeIndex ? 'bg-[var(--brand-primary)]/12 ring-1 ring-[var(--brand-primary)]/25' : 'hover:bg-[var(--surface)]'}`}>
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--surface)] text-[var(--brand-primary)]"><Icon className="h-4 w-4" /></span>
              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-[var(--ink)]">{result.label}</span><span className="block truncate text-xs text-[var(--muted)]">{result.detail}</span></span>
              <span className="text-[10px] text-[var(--muted)]">↵</span>
            </button> })}
          </div>
        })}
      </div>
      <div className="flex items-center justify-between border-t border-[var(--line)] px-4 py-2 text-[10px] text-[var(--muted)]"><span>↑↓ Navigate · Enter Open · Esc Close</span><span>Ctrl K / ⌘ K</span></div>
    </section>
  </div>
}
