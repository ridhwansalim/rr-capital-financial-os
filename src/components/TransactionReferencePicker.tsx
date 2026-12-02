import { useEffect, useRef, useState } from 'react'
import { Search, UserPlus, Users, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { localDB } from '../lib/db'
import { MAX_TRANSACTION_REFERENCES, referenceKey, type TransactionReference } from '../lib/transactionReferences'

type Choice = { kind: 'profile' | 'contact'; id: string; name: string }

export default function TransactionReferencePicker({ ownerId, value, onChange, query, onQueryChange, disabled }: {
  ownerId: string | null; value: TransactionReference[]; onChange: (value: TransactionReference[]) => void;
  query: string; onQueryChange: (value: string) => void; disabled: boolean;
}) {
  const [contacts, setContacts] = useState<Choice[]>([])
  const [results, setResults] = useState<Choice[]>([])
  const [focused, setFocused] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const keys = new Set(value.map(referenceKey))
  useEffect(() => {
    let cancelled = false
    setContacts([])
    if (!ownerId) return
    void (async () => {
      try {
        const cached = await localDB.contactCache.get(ownerId)
        if (!cancelled) setContacts((cached?.contacts || []).map(item => ({ ...item, kind: 'contact' })))
        if (!navigator.onLine) return
        const { data, error } = await supabase.from('contacts').select('id,name').eq('owner_id', ownerId).order('name')
        if (error) throw error
        if (cancelled) return
        await localDB.contactCache.put({ owner_id: ownerId, contacts: data || [] })
        setContacts((data || []).map(item => ({ ...item, kind: 'contact' })))
      } catch { if (!cancelled) setError('Online contact search is unavailable. Cached contacts can still be selected.') }
    })()
    return () => { cancelled = true }
  }, [ownerId])
  useEffect(() => {
    let cancelled = false
    const term = query.trim()
    setError(''); setBusy(Boolean(ownerId && term.length >= 2 && navigator.onLine))
    setResults(contacts.filter(item => !term || item.name.toLocaleLowerCase().includes(term.toLocaleLowerCase())).slice(0, 8))
    if (!ownerId || term.length < 2 || !navigator.onLine) return
    const timer = window.setTimeout(async () => {
      setBusy(true)
      try {
        const [people, local] = await Promise.all([
          supabase.rpc('search_users', { search_term: term }),
          supabase.from('contacts').select('id,name').eq('owner_id', ownerId).ilike('name', `%${term}%`).limit(8),
        ])
        if (cancelled) return
        if (people.error || local.error) throw people.error || local.error
        const next: Choice[] = [
          ...(local.data || []).map(item => ({ ...item, kind: 'contact' as const })),
          ...(people.data || []).filter((item: {id: string}) => item.id !== ownerId).map((item: {id: string; full_name?: string; username?: string}) => ({kind: 'profile' as const, id: item.id, name: item.full_name || item.username || 'Registered person'})),
        ]
        setResults(next.filter((item, index) => next.findIndex(other => referenceKey(other) === referenceKey(item)) === index))
      } catch { if (!cancelled) setError('Search could not finish. Retry or choose a cached contact.') }
      finally { if (!cancelled) setBusy(false) }
    }, 250)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [query, contacts, ownerId])
  const add = (choice: TransactionReference) => {
    if (disabled || keys.has(referenceKey(choice)) || value.length >= MAX_TRANSACTION_REFERENCES) return
    onChange([...value, choice]); onQueryChange(''); setFocused(true); input.current?.focus()
  }
  const choices = results.filter(item => !keys.has(referenceKey(item)))
  const term = query.trim()
  const canCreate = !busy && term.length >= 2 && !results.some(item => item.name.toLocaleLowerCase() === term.toLocaleLowerCase()) && !keys.has(referenceKey({kind:'new',name:term}))
  return <section className="fm-reference-picker fm-wide" aria-label="People references">
    <div className="fm-reference-heading"><label htmlFor="transaction-reference-search">People <span>Optional</span></label><small>{value.length ? `${value.length} selected` : 'Reference only'}</small></div>
    {!!value.length && <ul aria-label="Selected reference tags" className="fm-reference-chips">{value.map(item => <li key={referenceKey(item)}><Users size={13} aria-hidden="true" /><span>{item.name}</span><button type="button" disabled={disabled} aria-label={`Remove reference ${item.name}`} onClick={() => onChange(value.filter(other => referenceKey(other) !== referenceKey(item)))}><X size={14} /></button></li>)}</ul>}
    <div className="relative"><Search size={16} className="absolute left-3 top-3.5 text-[var(--muted)]" /><input ref={input} id="transaction-reference-search" value={query} onChange={event => onQueryChange(event.target.value)} disabled={disabled || value.length >= MAX_TRANSACTION_REFERENCES || !ownerId} placeholder="Search people or add a contact…" maxLength={100} aria-describedby="transaction-reference-help" aria-expanded={focused} aria-controls="transaction-reference-options" onFocus={() => setFocused(true)} onBlur={event => { if (!event.currentTarget.parentElement?.parentElement?.contains(event.relatedTarget)) setFocused(false) }} onKeyDown={event => {
      if (event.key === 'Escape' && focused) { event.preventDefault(); event.stopPropagation(); setFocused(false) }
      if (event.key === 'Enter') { event.preventDefault(); if (choices[0]) add(choices[0]); else if (canCreate) add({kind:'new',name:term}) }
    }} /></div>
    {focused && !disabled && value.length < MAX_TRANSACTION_REFERENCES && <div id="transaction-reference-options" className="rr-menu-surface fm-reference-options" onMouseDown={event => event.preventDefault()}>
      {busy && <p role="status">Searching…</p>}
      {choices.map(item => <button type="button" key={referenceKey(item)} onClick={() => add(item)}><Users size={15} /><span>{item.name}</span><small>{item.kind === 'profile' ? 'Registered person' : 'Contact'}</small></button>)}
      {canCreate && <button type="button" onClick={() => add({kind:'new',name:term})}><UserPlus size={15} /><span>Add “{term}” as a contact</span></button>}
      {!choices.length && !canCreate && !busy && <p>{term ? 'Already selected or no matches.' : 'Search for a person or contact.'}</p>}
    </div>}
    <p id="transaction-reference-help">Links people to this entry. No debts, shares, or approval requests.</p>
    {value.length >= MAX_TRANSACTION_REFERENCES && <p>Up to {MAX_TRANSACTION_REFERENCES} people per entry.</p>}
    {error && <p role="status">{error}</p>}
  </section>
}
