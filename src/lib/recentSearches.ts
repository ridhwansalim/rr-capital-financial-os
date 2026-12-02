import { supabase } from './supabase'

type HistoryEdit = { id: string; action: 'remember' | 'clear' | 'import'; terms: string[] }
const historyKey = (ownerId: string) => `rr:recent-searches:${ownerId}`
const queueKey = (ownerId: string) => `${historyKey(ownerId)}:pending`
const importedKey = (ownerId: string) => `${historyKey(ownerId)}:imported`
const listeners = new Set<() => void>()
const emptyHistory: string[] = []
let searches = emptyHistory
let owner: string | null = null
let initialized = false
let generation = 0
let runningGeneration: number | null = null
let refreshRequested = false
let channel: ReturnType<typeof supabase.channel> | null = null
let edits: HistoryEdit[] = []

function normalize(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  return value.flatMap(item => {
    if (typeof item !== 'string') return []
    const term = item.trim().replace(/\s+/g, ' ').slice(0, 100)
    const key = term.toLocaleLowerCase()
    if (term.length < 2 || seen.has(key)) return []
    seen.add(key)
    return [term]
  }).slice(0, 5)
}

function readStorage(key: string): unknown {
  try { return JSON.parse(localStorage.getItem(key) || 'null') }
  catch { return null }
}
function writeStorage(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)) }
  catch { /* Account storage remains authoritative when device storage is unavailable. */ }
}
function publish(value: string[]) {
  if (owner) writeStorage(historyKey(owner), value)
  if (JSON.stringify(searches) === JSON.stringify(value)) return
  searches = value
  listeners.forEach(listener => listener())
}
function applyEdit(value: string[], edit: HistoryEdit): string[] {
  if (edit.action === 'clear') return []
  return normalize(edit.action === 'import' ? [...value, ...edit.terms] : [...edit.terms, ...value])
}

/** One account store shared by both header instances and the keyboard palette. */
async function synchronize() {
  const currentOwner = owner
  const currentGeneration = generation
  if (!currentOwner || !navigator.onLine) return
  if (runningGeneration === currentGeneration) { refreshRequested = true; return }
  runningGeneration = currentGeneration
  try {
    do {
      refreshRequested = false
      let firstRead = true
      while (firstRead || edits.length) {
        firstRead = false
        const edit = edits[0]
        const { data, error } = await supabase.rpc('sync_recent_searches', {
          p_action: edit?.action || 'read', p_terms: edit?.terms || [],
        })
        if (currentGeneration !== generation) return
        if (error || !Array.isArray(data) || !data[0] || !Array.isArray(data[0].queries)) return
        if (edit) {
          edits = edits.filter(item => item.id !== edit.id)
          writeStorage(queueKey(currentOwner), edits)
          if (edit.action === 'import') writeStorage(importedKey(currentOwner), true)
        }
        publish(edits.reduce(applyEdit, normalize(data[0].queries)))
      }
    } while (refreshRequested && currentGeneration === generation)
  } catch {
    // Retain pending edits across restarts; retry on reconnect, focus, or open.
  } finally {
    if (runningGeneration === currentGeneration) runningGeneration = null
  }
}

export function refreshRecentSearches() { void synchronize() }

function setOwner(nextOwner: string | null) {
  if (owner === nextOwner) { refreshRecentSearches(); return }
  generation += 1
  owner = nextOwner
  if (channel) { void supabase.removeChannel(channel); channel = null }
  edits = []
  if (!owner) { publish([]); return }
  const cached = normalize(readStorage(historyKey(owner)))
  const pending = readStorage(queueKey(owner))
  if (Array.isArray(pending)) {
    edits = pending.filter((edit): edit is HistoryEdit => Boolean(edit && typeof edit.id === 'string'
      && ['remember', 'clear', 'import'].includes(edit.action) && Array.isArray(edit.terms)))
      .map(edit => ({ ...edit, terms: normalize(edit.terms) }))
  }
  if (!readStorage(importedKey(owner)) && !edits.some(edit => edit.action === 'import')) {
    edits.unshift({ id: crypto.randomUUID(), action: 'import', terms: cached })
    writeStorage(queueKey(owner), edits)
  }
  publish(edits.reduce(applyEdit, cached))
  const channelGeneration = generation
  channel = supabase.channel(`recent-searches:${owner}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'user_search_history', filter: `owner_id=eq.${owner}` }, () => {
      if (channelGeneration === generation) refreshRecentSearches()
    }).subscribe(status => {
      if (status === 'SUBSCRIBED' && channelGeneration === generation) refreshRecentSearches()
    })
  window.setTimeout(refreshRecentSearches, 0)
}

function initialize() {
  if (initialized) return
  initialized = true
  let authChanged = false
  supabase.auth.onAuthStateChange((_event, session) => {
    authChanged = true
    // Finish the auth callback before another Supabase call acquires its lock.
    window.setTimeout(() => setOwner(session?.user.id || null), 0)
  })
  void supabase.auth.getSession().then(({ data }) => {
    if (!authChanged) setOwner(data.session?.user.id || null)
  })
  window.addEventListener('online', refreshRecentSearches)
  window.addEventListener('rr:profile-reset', event => {
    if ((event as CustomEvent<{ ownerId: string }>).detail?.ownerId !== owner) return
    const currentOwner = owner
    setOwner(null)
    setOwner(currentOwner)
  })
  window.addEventListener('focus', refreshRecentSearches)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refreshRecentSearches()
  })
  window.addEventListener('storage', event => {
    if (owner && (event.key === null || event.key === historyKey(owner))) refreshRecentSearches()
  })
  // Fallback when a mobile network temporarily disconnects the realtime channel.
  window.setInterval(() => {
    if (document.visibilityState === 'visible') refreshRecentSearches()
  }, 20_000)
}

function enqueue(action: 'remember' | 'clear', value?: string) {
  const terms = normalize([value])
  if (!owner || (action === 'remember' && !terms.length)) return
  const edit: HistoryEdit = { id: crypto.randomUUID(), action, terms }
  edits.push(edit)
  writeStorage(queueKey(owner), edits)
  publish(applyEdit(searches, edit))
  refreshRecentSearches()
}
export const rememberSearch = (value: string) => enqueue('remember', value)
export const clearRecentSearches = () => enqueue('clear')
export const getRecentSearches = () => searches
export const getServerRecentSearches = () => emptyHistory
export function subscribeRecentSearches(listener: () => void) {
  listeners.add(listener)
  initialize()
  return () => { listeners.delete(listener) }
}
