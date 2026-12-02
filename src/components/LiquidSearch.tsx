import { searchPlatform, createSearchRecordIndex, matchesSearch, transactionSearchType } from '../lib/platformSearch'
import { Capacitor } from '@capacitor/core'
import '../styles/liquid-search-results.css'
import { resolveSpotlightKey } from '../lib/spotlightSearch'
import { loadTransactionReferences } from '../lib/transactionReferenceData'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { ArrowDownLeft, CreditCard, History, Loader2, Search, Target, UserRound, Wallet, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import type { FeatureFlags } from '../lib/optionalFeatures'
import { useRecentSearches } from '../hooks/useRecentSearches'

type SearchSuggestion = { id: string; label: string; detail: string; to: string; icon: typeof Search }

export default function LiquidSearch({ isExpanded, onClose, flags: availableFlags }: { isExpanded: boolean; onClose: () => void; flags: FeatureFlags }) {
  const [activeIndex, setActiveIndex] = useState(0)
  const [activeId, setActiveId] = useState<string | null>(null)
  const references = useRef<ReturnType<typeof loadTransactionReferences> | null>(null)
  const getReferences = () => {
    if (!references.current) { const request = loadTransactionReferences(); references.current = request; void request.catch(()=>{if(references.current===request)references.current=null}) }
    return references.current
  }
  const cache = useRef(new Map<string, SearchSuggestion[]>())
  const records = useRef(createSearchRecordIndex<SearchSuggestion>())
  const [dataRevision, setDataRevision] = useState(0)
  const owner = useRef<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [suggestions, setSuggestions] = useState<SearchSuggestion[]>([])
  const [showAllResults, setShowAllResults] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [hasSearchError, setHasSearchError] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const navigate = useNavigate()
  const { recentSearches, rememberSearch, clearRecentSearches, refreshRecentSearches } = useRecentSearches()
  const query = searchQuery.trim()
  const immediateShortcuts = useMemo(() => query ? searchPlatform(query, availableFlags, Capacitor.isNativePlatform()) : [], [query, availableFlags])
  const knownRecords = new Map([...records.current.search(query), ...suggestions].map(item => [item.id, item]))
  const displaySuggestions = [...immediateShortcuts, ...[...knownRecords.values()].filter(item => !/^(route|settings):/.test(item.id) && (!item.id.startsWith('budget:') || availableFlags.budgets) && (!item.id.startsWith('shopping-list:') || availableFlags.shopping_lists))]
  const visible = isExpanded && (query.length > 0 || recentSearches.length > 0)
  const close = useCallback(() => {
    rememberSearch(query)
    onClose()
    cache.current.clear(); references.current = null; setSuggestions([])
    setSearchQuery('')
  }, [query, rememberSearch, onClose])

  useEffect(() => { setShowAllResults(false); setActiveIndex(0); setActiveId(null) }, [query])
  useEffect(() => {
    const sync = (id: string | null) => {
      if (owner.current === id) return
      const previous = owner.current; owner.current = id
      cache.current.clear(); records.current.clear(); references.current = null; setSuggestions([]); setHasSearchError(false)
      if (previous) setSearchQuery('')
    }
    let revision = 0
    const {data:{subscription}} = supabase.auth.onAuthStateChange((_event, session) => {revision++;sync(session?.user.id || null)})
    void supabase.auth.getSession().then(({data}) => {if(revision===0)sync(data.session?.user.id || null)})
    return () => subscription.unsubscribe()
  }, [])
  useEffect(() => {
    const invalidate = () => {
      cache.current.clear(); records.current.clear(); references.current = null
      setSuggestions([]); setDataRevision(value => value + 1)
    }
    const events = ['rr:financial-data-changed', 'rr:savings-vaults-changed', 'rr:features-changed', 'rr:contacts-changed', 'rr:page-data-mutated']
    events.forEach(event => window.addEventListener(event, invalidate))
    return () => events.forEach(event => window.removeEventListener(event, invalidate))
  }, [])
  useEffect(() => {
    if (!isExpanded) return
    const previous = document.activeElement as HTMLElement | null
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const viewport = () => panelRef.current?.closest<HTMLElement>('.liquid-search-overlay')?.style.setProperty('--search-viewport-height', `${window.visualViewport?.height || window.innerHeight}px`)
    viewport(); window.visualViewport?.addEventListener('resize',viewport)
    const keyboard = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return
      const controls = [...(panelRef.current?.querySelectorAll<HTMLElement>('input,button:not(:disabled):not([tabindex="-1"])') || [])]
      const first = controls[0], last = controls[controls.length-1]
      if (event.shiftKey && document.activeElement === first) {event.preventDefault();last?.focus()}
      else if (!event.shiftKey && document.activeElement === last) {event.preventDefault();first?.focus()}
    }
    document.addEventListener('keydown',keyboard)
    return () => { window.visualViewport?.removeEventListener('resize',viewport); document.body.style.overflow = overflow; document.removeEventListener('keydown',keyboard);previous?.focus?.({preventScroll:true}) }
  }, [isExpanded])


  useEffect(() => {
    if (isExpanded) { inputRef.current?.focus(); refreshRecentSearches() }
  }, [isExpanded, refreshRecentSearches])

  useEffect(() => {
    if (!isExpanded || query.length < 1) {
      setSuggestions([])
      setIsLoading(false)
      return
    }

    let cancelled = false
    const controller = new AbortController()
    setIsLoading(true)
    setHasSearchError(false)
    const cached = cache.current.get(`${owner.current}:${query.toLocaleLowerCase()}`)
    if (cached) setSuggestions(cached)
    else setSuggestions(previous => { const records=previous.filter(item=>!/^(route|settings):/.test(item.id)); const matched=records.filter(item=>matchesSearch(`${item.label} ${item.detail}`, query)); return matched.length?matched:records })
    const timer = window.setTimeout(async () => {
      setIsLoading(true)
      try {
        const pattern = `%${query.slice(0, 100)}%`
        // These table queries are scoped by Supabase RLS to the signed-in
        // profile and its shared records. No sample or global-directory data.
        const { data: { session }, error: sessionError } = await supabase.auth.getSession()
        if (sessionError) throw sessionError
        if (cancelled) return
        const ownerId = session?.user.id
        if (!ownerId) {
          setSuggestions([])
          setHasSearchError(false)
          return
        }
        if (owner.current !== ownerId) { cache.current.clear(); records.current.clear(); references.current = null; setSuggestions([]); owner.current = ownerId }
        const flags = availableFlags
        const partial = new Map<string,SearchSuggestion>()
        const rank = (item: SearchSuggestion) => { const label=item.label.toLocaleLowerCase(),term=query.toLocaleLowerCase();return label===term?0:label.startsWith(term)?1:label.includes(term)?2:3 }
        const publish = (items: SearchSuggestion[]) => {
          if(cancelled || owner.current!==ownerId)return
          records.current.add(items)
          for(const item of items)partial.set(item.id,item)
          if(partial.size)setSuggestions(previous=>{
            // A fast People response must not erase Accounts still refreshing.
            // Replace stale rows only once the complete query reconciles below.
            const rows=new Map(previous.filter(item=>!/^(route|settings):/.test(item.id)).map(item=>[item.id,item]))
            for(const item of partial.values())rows.set(item.id,item)
            return [...rows.values()].sort((a,b)=>rank(a)-rank(b))
          })
        }
        const progressive = <T,>(request: PromiseLike<{data:T[]|null;error:unknown}>, map:(row:T)=>SearchSuggestion|null) => Promise.resolve(request).then(response=>{
          if(response.data)publish(response.data.map(map).filter((item):item is SearchSuggestion=>item!==null))
          return response
        })
        const accountMatch = (row:{id:string;name:string;type:string;institution?:string|null;card_network?:string|null;last_four?:string|null}):SearchSuggestion => ({id:`account:${row.id}`,label:row.name,detail:[row.type.replace(/_/g,' '),row.institution,row.card_network,row.last_four?`ending ${row.last_four}`:''].filter(Boolean).join(' · '),to:`/accounts/${row.id}`,icon:row.type.includes('credit')?CreditCard:Wallet})
        const transactionMatch = (row:{id:string;description?:string|null;amount:number|string;contact_id?:string|null;tagged_profile_id?:string|null}):SearchSuggestion => ({id:`transaction:${row.id}`,label:row.description||'Transaction',detail:`₹${Number(row.amount).toLocaleString('en-IN')} · Transaction`,to:row.contact_id?`/ledger?contact_id=${row.contact_id}`:row.tagged_profile_id?`/ledger?profile_id=${row.tagged_profile_id}`:'/ledger',icon:ArrowDownLeft})
        const amount = Number(query.replace(/[₹,\s]/g, ''))
        const amountSearch = Number.isFinite(amount) && amount > 0
          ? progressive(supabase.from('transactions').select('id,description,amount,contact_id,tagged_profile_id').eq('amount', amount).order('created_at', { ascending: false }).limit(15).abortSignal(controller.signal), transactionMatch)
          : Promise.resolve({ data: [], error: null })
        const connectedProfiles = supabase.from('transactions').select('tagged_profile_id').eq('owner_id', ownerId).not('tagged_profile_id', 'is', null).limit(100).abortSignal(controller.signal).then(async response=>{
          const ids=[...new Set((response.data||[]).map(row=>row.tagged_profile_id).filter((id):id is string=>Boolean(id)))].slice(0,100)
          const profileLabels=!cancelled && owner.current===ownerId && ids.length ? await supabase.rpc('profile_labels',{p_profile_ids:ids}).abortSignal(controller.signal) : {data:[],error:null}
          const matches=((profileLabels.data||[]) as Array<{id:string;full_name:string|null;username:string|null}>).filter(row=>`${row.full_name||''} ${row.username||''}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()))
          publish(matches.map(row=>({id:`profile:${row.id}`,label:row.full_name||row.username||'Registered contact',detail:row.username?`@${row.username} · Connected profile`:'Connected registered profile',to:`/customers/${row.id}?kind=profile`,icon:UserRound})))
          return {...response,profileLabels}
        })
        const [accounts, accountInstitutions, accountNetworks, accountDigits, transactions, amountTransactions, transactionsByContact, transactionsByCategory, transactionsByType, contacts, linkedProfiles, emis, chittis, obligations, obligationReasons, vaults, shoppingLists, budgets, referenceTags] = await Promise.all([
          progressive(supabase.from('accounts').select('id,name,type,institution,card_network,last_four').ilike('name', pattern).limit(15).abortSignal(controller.signal), accountMatch),
          progressive(supabase.from('accounts').select('id,name,type,institution,card_network,last_four').ilike('institution', pattern).limit(15).abortSignal(controller.signal), accountMatch),
          progressive(supabase.from('accounts').select('id,name,type,institution,card_network,last_four').ilike('card_network', pattern).limit(15).abortSignal(controller.signal), accountMatch),
          progressive(supabase.from('accounts').select('id,name,type,institution,card_network,last_four').ilike('last_four', pattern).limit(15).abortSignal(controller.signal), accountMatch),
          progressive(supabase.from('transactions').select('id,description,amount,contact_id,tagged_profile_id').ilike('description', pattern).order('created_at', { ascending: false }).limit(15).abortSignal(controller.signal), transactionMatch),
          amountSearch,
          progressive(supabase.from('transactions').select('id,description,amount,contact_id,tagged_profile_id,contacts!inner(id,name)').ilike('contacts.name', pattern).order('created_at', { ascending: false }).limit(15).abortSignal(controller.signal), transactionMatch),
          progressive(supabase.from('transactions').select('id,description,amount,contact_id,tagged_profile_id,transaction_categories!inner(name)').ilike('transaction_categories.name', pattern).order('created_at', { ascending: false }).limit(15).abortSignal(controller.signal), transactionMatch),
          transactionSearchType(query) ? progressive(supabase.from('transactions').select('id,description,amount,contact_id,tagged_profile_id').eq('type', transactionSearchType(query)!).order('created_at', { ascending: false }).limit(15).abortSignal(controller.signal), transactionMatch) : Promise.resolve({ data: [], error: null }),
          progressive(supabase.from('contacts').select('id,name').eq('owner_id', ownerId).ilike('name', pattern).limit(15).abortSignal(controller.signal), row=>({id:`contact:${row.id}`,label:row.name,detail:'Your contact',to:`/customers/${row.id}?kind=contact`,icon:UserRound})),
          connectedProfiles,
          progressive(supabase.from('recurring_emis').select('id,name,status').ilike('name', pattern).limit(15).abortSignal(controller.signal), row=>({id:`emi:${row.id}`,label:row.name,detail:`EMI · ${row.status}`,to:'/debts',icon:CreditCard})),
          progressive(supabase.from('chittis').select('id,name,status').ilike('name', pattern).limit(15).abortSignal(controller.signal), row=>({id:`chitti:${row.id}`,label:row.name,detail:`Chitti · ${row.status}`,to:'/chittis',icon:ArrowDownLeft})),
          progressive(supabase.from('obligations').select('id,description,reason,status').ilike('description', pattern).limit(15).abortSignal(controller.signal), row=>({id:`obligation:${row.id}`,label:row.description||row.reason||'Debt / IOU',detail:`Debt · ${row.status}`,to:'/debts',icon:CreditCard})),
          progressive(supabase.from('obligations').select('id,description,reason,status').ilike('reason', pattern).limit(15).abortSignal(controller.signal), row=>({id:`obligation:${row.id}`,label:row.description||row.reason||'Debt / IOU',detail:`Debt · ${row.status}`,to:'/debts',icon:CreditCard})),
          progressive(supabase.from('savings_vaults').select('id,name,current_balance').eq('user_id', ownerId).ilike('name', pattern).limit(15).abortSignal(controller.signal), row=>({id:`vault:${row.id}`,label:row.name,detail:'Savings vault',to:`/vaults/${row.id}`,icon:Wallet})),
          flags.shopping_lists ? progressive(supabase.from('shopping_lists').select('id,name').eq('owner_id', ownerId).ilike('name', pattern).limit(15).abortSignal(controller.signal), row=>({id:`shopping-list:${row.id}`,label:row.name,detail:'Shopping list',to:'/shopping-lists',icon:Search})) : Promise.resolve({ data: [], error: null }),
          flags.budgets ? progressive(supabase.from('budget_envelopes').select('id,monthly_limit,transaction_categories!inner(name)').eq('owner_id', ownerId).ilike('transaction_categories.name', pattern).limit(15).abortSignal(controller.signal), row=>{const c=Array.isArray(row.transaction_categories)?row.transaction_categories[0]:row.transaction_categories;return c?.name.toLocaleLowerCase().includes(query.toLocaleLowerCase())?{id:`budget:${row.id}`,label:`${c.name} budget`,detail:`Monthly limit · ₹${Number(row.monthly_limit).toLocaleString('en-IN')}`,to:'/budgets',icon:Target}:null}) : Promise.resolve({ data: [], error: null }),
          getReferences(),
        ])
        if (cancelled || owner.current !== ownerId) return

        const items: SearchSuggestion[] = []
        const normalizedQuery = query.toLocaleLowerCase()
        const profileLabels = linkedProfiles.profileLabels
        const accountRows = new Map<string, NonNullable<typeof accounts.data>[number]>()
        for (const row of [...(accounts.data || []), ...(accountInstitutions.data || []), ...(accountNetworks.data || []), ...(accountDigits.data || [])]) accountRows.set(row.id, row)
        for (const row of accountRows.values()) items.push({ id: `account:${row.id}`, label: row.name, detail: [row.type.replace(/_/g, ' '), row.institution, row.card_network, row.last_four ? `ending ${row.last_four}` : ''].filter(Boolean).join(' · '), to: `/accounts/${row.id}`, icon: row.type.includes('credit') ? CreditCard : Wallet })
        for (const row of contacts.data || []) items.push({ id: `contact:${row.id}`, label: row.name, detail: 'Your contact', to: `/customers/${row.id}?kind=contact`, icon: UserRound })
        const matchingProfiles = (profileLabels.data || []).filter((row: { full_name?: string | null; username?: string | null }) => `${row.full_name || ''} ${row.username || ''}`.toLocaleLowerCase().includes(normalizedQuery)) as Array<{ id: string; full_name: string | null; username: string | null }>
        for (const row of matchingProfiles) items.push({ id: `profile:${row.id}`, label: row.full_name || row.username || 'Registered contact', detail: row.username ? `@${row.username} · Connected profile` : 'Connected registered profile', to: `/customers/${row.id}?kind=profile`, icon: UserRound })
        for (const row of referenceTags.filter(row => row.name.toLocaleLowerCase().includes(normalizedQuery))) {
          const kind = row.contact_id ? 'contact' : 'profile'; const id = row.contact_id || row.profile_id
          if (id && !items.some(item => item.id === `${kind}:${id}`)) items.push({id:`${kind}:${id}`,label:row.name,detail:'Linked transaction reference',to:`/customers/${id}?kind=${kind}`,icon:UserRound})
        }
        const matchingReferenceIds = [...new Set(referenceTags.filter(row => row.name.toLocaleLowerCase().includes(normalizedQuery)).map(row => row.transaction_id))].slice(0, 50)
        const referenceTransactions = matchingReferenceIds.length ? await supabase.from('transactions').select('id,description,amount,contact_id,tagged_profile_id').in('id',matchingReferenceIds).order('created_at',{ascending:false}).limit(15).abortSignal(controller.signal) : {data:[]}
        if (cancelled || owner.current !== ownerId) return
        const transactionRows = new Map<string, NonNullable<typeof transactions.data>[number]>()
        for (const row of [...(transactions.data || []), ...(amountTransactions.data || []), ...(transactionsByContact.data || []), ...(transactionsByCategory.data || []), ...(transactionsByType.data || []), ...(referenceTransactions.data || [])]) transactionRows.set(row.id, row)
        for (const row of transactionRows.values()) items.push({ id: `transaction:${row.id}`, label: row.description || 'Transaction', detail: `₹${Number(row.amount).toLocaleString('en-IN')} · Transaction`, to: row.contact_id ? `/ledger?contact_id=${row.contact_id}` : row.tagged_profile_id ? `/ledger?profile_id=${row.tagged_profile_id}` : '/ledger', icon: ArrowDownLeft })
        for (const row of emis.data || []) items.push({ id: `emi:${row.id}`, label: row.name, detail: `EMI · ${row.status}`, to: '/debts', icon: CreditCard })
        for (const row of chittis.data || []) items.push({ id: `chitti:${row.id}`, label: row.name, detail: `Chitti · ${row.status}`, to: '/chittis', icon: ArrowDownLeft })
        const obligationRows = new Map<string, NonNullable<typeof obligations.data>[number]>()
        for (const row of [...(obligations.data || []), ...(obligationReasons.data || [])]) obligationRows.set(row.id, row)
        for (const row of obligationRows.values()) items.push({ id: `obligation:${row.id}`, label: row.description || row.reason || 'Debt / IOU', detail: `Debt · ${row.status}`, to: '/debts', icon: CreditCard })
        for (const row of vaults.data || []) items.push({ id: `vault:${row.id}`, label: row.name, detail: 'Savings vault', to: `/vaults/${row.id}`, icon: Wallet })
        for (const row of shoppingLists.data || []) items.push({ id: `shopping-list:${row.id}`, label: row.name, detail: 'Shopping list', to: '/shopping-lists', icon: Search })
        for (const row of budgets.data || []) {
          const category = Array.isArray(row.transaction_categories) ? row.transaction_categories[0] : row.transaction_categories
          const categoryName = category && typeof category === 'object' && 'name' in category ? String(category.name) : ''
          if (categoryName.toLocaleLowerCase().includes(query.toLocaleLowerCase())) items.push({ id: `budget:${row.id}`, label: `${categoryName} budget`, detail: `Monthly limit · ₹${Number(row.monthly_limit).toLocaleString('en-IN')}`, to: '/budgets', icon: Target })
        }
        const next = items.sort((a, b) => {
          const rank = (item: SearchSuggestion) => {
            const label = item.label.toLocaleLowerCase()
            if (label === normalizedQuery) return 0
            if (label.startsWith(normalizedQuery)) return 1
            if (label.includes(normalizedQuery)) return 2
            return 3
          }
          return rank(a) - rank(b)
        })
        records.current.add(next)
        cache.current.set(`${ownerId}:${normalizedQuery}`, next)
        if (cache.current.size > 30) cache.current.delete(cache.current.keys().next().value!)
        setSuggestions(next)
        setHasSearchError([accounts, accountInstitutions, accountNetworks, accountDigits, transactions, amountTransactions, transactionsByContact, transactionsByCategory, transactionsByType, contacts, linkedProfiles, profileLabels, emis, chittis, obligations, obligationReasons, vaults, shoppingLists, budgets].some(response => Boolean(response.error)))
      } catch {
        if (!cancelled) setHasSearchError(true)
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    }, 70)
    return () => { cancelled = true; controller.abort(); window.clearTimeout(timer) }
  }, [isExpanded, query, availableFlags, dataRevision])


  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node) && !panelRef.current?.contains(event.target as Node)) {
        if (isExpanded) close()
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && isExpanded) {
        close()
      }
    }
    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isExpanded, close])

  const openFullSearch = () => { rememberSearch(query); setShowAllResults(true) }
  const selectSuggestion = (item: SearchSuggestion) => { close(); navigate(item.to) }
  const category = (item: SearchSuggestion) => {
    const kind = item.id.split(':')[0]
    if (kind === 'route' || kind === 'settings') return 'Shortcuts'
    if (kind === 'contact' || kind === 'profile') return 'People'
    if (kind === 'account') return /credit|pay later/.test(item.detail) ? 'Credit Cards' : 'Accounts'
    if (kind === 'transaction') return 'Ledger'
    if (kind === 'vault') return 'Vaults'
    if (['goal','budget','shopping-list'].includes(kind)) return 'Planning'
    return 'Commitments'
  }
  const recent = recentSearches.filter(term => term.toLocaleLowerCase().includes(query.toLocaleLowerCase()) && (!query || term.toLocaleLowerCase() !== query.toLocaleLowerCase())).slice(0,3)
  const groups = ['Shortcuts','People','Credit Cards','Accounts','Ledger','Commitments','Vaults','Planning'].map(label => ({label,items:displaySuggestions.filter(item=>category(item)===label)})).filter(group=>group.items.length)
  const shownGroups = groups.map(group=>({...group,items:showAllResults?group.items:group.items.slice(0,3)}))
  const entries = [...recent.map(term=>({id:`recent:${term}`,label:term,action:()=>{setSearchQuery(term);inputRef.current?.focus()}})),...(query ? shownGroups.flatMap(group=>group.items.map(item=>({...item,action:()=>selectSuggestion(item)}))) : [])]
  const rememberedIndex = activeId ? entries.findIndex(item=>item.id===activeId) : -1
  const active = rememberedIndex>=0 ? rememberedIndex : Math.min(activeIndex,Math.max(0,entries.length-1))
  const keyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') return
    const command = resolveSpotlightKey(event.key,active,entries.length)
    if (!command.handled) return
    event.preventDefault()
    if (command.command === 'select') entries[command.index]?.action()
    else {setActiveIndex(command.index);setActiveId(entries[command.index]?.id || null)}
  }
  const optionProps = (id: string) => {
    const index = entries.findIndex(item=>item.id===id)
    return {role:'option',id:`rr-liquid-option-${index}`,tabIndex:-1,'aria-selected':index===active,onMouseEnter:()=>{setActiveIndex(index);setActiveId(id)},onMouseDown:(event:React.MouseEvent)=>event.preventDefault()}
  }
  useEffect(() => { if (isExpanded) document.getElementById(`rr-liquid-option-${active}`)?.scrollIntoView({block:'nearest'}) }, [active,isExpanded])
  return isExpanded ? createPortal(
    <div className="liquid-search-overlay" onPointerDown={event=>{if(event.target===event.currentTarget)close()}}>
      <section ref={panelRef} role="dialog" aria-modal="true" aria-label="Search RR Capital" className="liquid-search-dialog">
        <div className="liquid-search-bar">
          <Search aria-hidden="true" className="liquid-search-leading-icon" />
          <input ref={inputRef} role="combobox" aria-expanded={visible} aria-controls="rr-liquid-results" aria-autocomplete="list" aria-activedescendant={entries.length?`rr-liquid-option-${active}`:undefined} value={searchQuery} onChange={event=>setSearchQuery(event.target.value)} onKeyDown={keyDown} aria-label="Search your connected RR Capital data" placeholder="Search anything in RR Capital..." autoComplete="off" />
          <button type="button" className="liquid-search-clear" aria-label="Clear search" onClick={()=>{rememberSearch(query);setSearchQuery('');inputRef.current?.focus()}}>Clear</button>
        </div>
        <div id="rr-liquid-results" role="listbox" aria-label="Connected search results" data-updating={isLoading} className={`rr-menu-surface liquid-suggestions ${visible?'is-visible':''}`} aria-hidden={!visible}>
          {recent.length>0 && <div role="group" aria-label="Recent searches"><div className="liquid-recent-heading"><p className="liquid-suggestions-heading">Recent searches</p><button type="button" onClick={clearRecentSearches}>Clear history</button></div>{recent.map(term=><button key={term} type="button" {...optionProps(`recent:${term}`)} className="liquid-suggestion-item" onClick={()=>{setSearchQuery(term);inputRef.current?.focus()}}><History aria-hidden="true"/><span className="liquid-suggestion-copy"><strong>{term}</strong><small>Search again</small></span></button>)}</div>}
          {query && <><div className="liquid-search-results-heading"><p className="liquid-suggestions-heading">Matches in your profile</p><span className="liquid-search-updating" role="status">{isLoading?<><Loader2 aria-hidden="true"/>Updating results</>:''}</span></div>
            {shownGroups.map(group=><div key={group.label} role="group" aria-label={group.label} className="liquid-search-result-group"><p className="liquid-suggestions-heading">{group.label}</p>{group.items.map(item=>{const Icon=item.icon;return <button key={item.id} type="button" {...optionProps(item.id)} className="liquid-suggestion-item" onClick={()=>selectSuggestion(item)}><Icon aria-hidden="true"/><span className="liquid-suggestion-copy"><strong>{item.label}</strong><small>{item.detail}</small></span><span className="liquid-suggestion-open">Open</span></button>})}</div>)}
            {!isLoading && !displaySuggestions.length && <p className="liquid-suggestions-empty">{hasSearchError?'Some connected details could not be searched. Try again shortly.':'No matching connected details. Try another search.'}</p>}
            {!isLoading && hasSearchError && displaySuggestions.length>0 && <p className="liquid-suggestions-status">Some matches could not be refreshed.</p>}
            {displaySuggestions.length>0 && <button type="button" className="liquid-suggestions-all" onClick={()=>showAllResults?setShowAllResults(false):openFullSearch()}>{showAllResults?'Show fewer matches':`See all connected data · ${displaySuggestions.length} matches`}</button>}
          </>}
        </div>
        {!visible && <p className="liquid-search-hint">Search the accounts, activity, people and settings connected to your profile</p>}
        <button type="button" className="liquid-search-dismiss" aria-label="Close search" onClick={close}><X aria-hidden="true"/></button>
      </section>
    </div>,document.body
  ) : null
}

export function LiquidSearchTrigger({onOpen}:{onOpen:()=>void}) {
  return <button type="button" className="app-header-icon liquid-search-trigger" aria-label="Open search" aria-haspopup="dialog" title="Search RR Capital (Ctrl+K)" onClick={onOpen}><Search aria-hidden="true" className="app-header-action-glyph"/></button>
}
