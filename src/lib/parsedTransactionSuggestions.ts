import { useSyncExternalStore } from 'react'
import { App } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { supabase } from './supabase'
import { MessagingIntake, type ParsedMessageCandidate } from './messagingIntake'
import { mergeLocalSuggestionPreview } from './parsedSuggestionMatching'

export type ParsedSuggestion = ParsedMessageCandidate & {
  candidateKey: string
  ownerId: string
  ledgerRequestId: string
  synced: boolean
  sources: Array<'sms' | 'notification'>
}
type SuggestionRow = {
  id: string; owner_id: string; candidate_key: string; amount: number; direction: 'expense' | 'income'
  description: string; bank: string; account_suffix: string; source: 'sms' | 'notification'
  received_at: string; ledger_request_id: string; status: 'pending' | 'dismissed' | 'saved'
  duplicate_of: string | null; transaction_reference: string; message_fingerprint: string; sources: Array<'sms' | 'notification'>
}
type Snapshot = { items: ParsedSuggestion[]; loading: boolean; error: string }
const empty: Snapshot = { items: [], loading: true, error: '' }
let snapshot = empty
const listeners = new Set<() => void>()
const native = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android'
let owner: string | null | undefined
let generation = 0
let activeGeneration: number | null = null
let refreshRequested = false
let initialized = false
let channel: ReturnType<typeof supabase.channel> | null = null
let nativeOwnerUpdate: Promise<void> = Promise.resolve()
const dismissalKey = (id: string) => `rr:parsed-suggestion-dismissals:${id}`
function pendingDismissals(id: string): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(dismissalKey(id)) || '[]')
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
  } catch { return [] }
}
function saveDismissals(id: string, keys: string[]) {
  try { localStorage.setItem(dismissalKey(id), JSON.stringify(keys)) } catch { /* Retain visible session state. */ }
}
function publish(next: Snapshot) {
  snapshot = next
  listeners.forEach(listener => listener())
}
function fromRow(row: SuggestionRow): ParsedSuggestion {
  return { id: row.id, candidateKey: row.candidate_key, ownerId: row.owner_id,
    amount: Number(row.amount), direction: row.direction, transactionType: row.direction === 'expense' ? 'debit' : 'credit',
    description: row.description, bank: row.bank, accountSuffix: row.account_suffix, source: row.source,
    receivedAt: Date.parse(row.received_at), ledgerRequestId: row.ledger_request_id, synced: true,
    transactionReference: row.transaction_reference, messageFingerprint: row.message_fingerprint,
    sources: row.sources?.length ? row.sources : [row.source] }
}
function fromNative(item: ParsedMessageCandidate, ownerId: string): ParsedSuggestion {
  const hex = item.id.slice(0, 32).padStart(32, '0')
  return { ...item, id: `local:${item.id}`, candidateKey: item.id, ownerId, synced: false, sources: [item.source],
    ledgerRequestId: `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}` }
}

async function synchronize() {
  const currentOwner = owner
  const runGeneration = generation
  if (!currentOwner) return
  if (activeGeneration === runGeneration) { refreshRequested = true; return }
  activeGeneration = runGeneration
  const current = () => runGeneration === generation
  try {
    do {
      refreshRequested = false
      let local: ParsedMessageCandidate[] = []
      if (native) {
        await nativeOwnerUpdate
        if (!current()) return
        const result = await MessagingIntake.getCandidates({ ownerId: currentOwner })
        if (!current()) return
        local = (result.candidates || []).filter(item => /^[0-9a-f]{8,64}$/.test(item.id))
        if(navigator.onLine && local.length){
          const reset=await supabase.rpc('get_financial_reset_state')
          if(reset.error)throw reset.error
          if(!current())return
          const cutoff=typeof reset.data==='string'?Date.parse(reset.data):NaN
          if(Number.isFinite(cutoff)){
            for(const candidate of local.filter(item=>item.receivedAt<cutoff)){
              await MessagingIntake.dismissCandidate({id:candidate.id,ownerId:currentOwner})
              if(!current())return
            }
            local=local.filter(item=>item.receivedAt>=cutoff)
          }
        }
        const byKey = new Map(snapshot.items.map(item => [item.candidateKey, item]))
        for (const item of local) if (!byKey.has(item.id)) byKey.set(item.id, fromNative(item, currentOwner))
        const dismissed = new Set(pendingDismissals(currentOwner))
        publish({ ...snapshot, items: mergeLocalSuggestionPreview([...byKey.values()].filter(item => !dismissed.has(item.candidateKey))) })
      }
      if (!navigator.onLine) throw new Error('offline')
      if (local.length) {
        // Whitelist normalized fields: never forward a raw SMS or notification object.
        const { data, error } = await supabase.rpc('import_parsed_transaction_suggestions', {
          p_owner_id: currentOwner,
          p_candidates: local.map(item => ({ id: item.id, amount: item.amount, direction: item.direction,
            description: item.description, bank: item.bank, accountSuffix: item.accountSuffix,
            source: item.source, receivedAt: item.receivedAt, transactionReference: item.transactionReference || '',
            messageFingerprint: item.messageFingerprint || '' })),
        })
        if (!current()) return
        if (error) throw error
        for (const row of (data || []) as SuggestionRow[]) {
          if (row.status !== 'pending' || row.duplicate_of) {
            await MessagingIntake.dismissCandidate({ id: row.candidate_key, ownerId: currentOwner })
            if (!current()) return
          }
        }
      }
      for (const key of pendingDismissals(currentOwner)) {
        const { error } = await supabase.rpc('dismiss_parsed_transaction_suggestion', { p_owner_id: currentOwner, p_candidate_key: key })
        if (!current()) return
        if (error) throw error
        if (native) await MessagingIntake.dismissCandidate({ id: key, ownerId: currentOwner })
        if (!current()) return
        saveDismissals(currentOwner, pendingDismissals(currentOwner).filter(item => item !== key))
      }
      const rows: SuggestionRow[] = []
      for (let offset = 0; ; offset += 250) {
        const { data, error } = await supabase.from('parsed_transaction_suggestions')
          .select('id,owner_id,candidate_key,amount,direction,description,bank,account_suffix,source,received_at,ledger_request_id,status,duplicate_of,transaction_reference,message_fingerprint,sources')
          .eq('owner_id', currentOwner).eq('status', 'pending').is('duplicate_of', null).order('received_at', { ascending: false }).order('id')
          .range(offset, offset + 249)
        if (!current()) return
        if (error) throw error
        rows.push(...(data || []) as SuggestionRow[])
        if (!data || data.length < 250) break
      }
      const dismissed = new Set(pendingDismissals(currentOwner))
      publish({ items: rows.map(fromRow).filter(item => !dismissed.has(item.candidateKey)), loading: false, error: '' })
    } while (refreshRequested && current())
  } catch {
    if (current()) publish({ ...snapshot, loading: false, error: native
      ? 'Could not sync suggestions. Your phone keeps them safe; retry when connected.'
      : 'Could not sync transaction suggestions. Please retry when connected.' })
  } finally {
    if (activeGeneration === runGeneration) activeGeneration = null
  }
}

export function refreshParsedSuggestions() { void synchronize() }
function setOwner(id: string | null) {
  if (id === owner) { refreshParsedSuggestions(); return }
  generation += 1
  owner = id
  if (channel) { void supabase.removeChannel(channel); channel = null }
  publish({ items: [], loading: Boolean(id), error: '' })
  if (native) nativeOwnerUpdate = nativeOwnerUpdate.catch(() => {}).then(() => MessagingIntake.setActiveOwner({ ownerId: id }))
  if (!id) return
  const channelGeneration = generation
  channel = supabase.channel(`parsed-suggestions:${id}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'parsed_transaction_suggestions', filter: `owner_id=eq.${id}` }, () => {
      if (channelGeneration === generation) refreshParsedSuggestions()
    }).subscribe(status => { if (status === 'SUBSCRIBED' && channelGeneration === generation) refreshParsedSuggestions() })
  refreshParsedSuggestions()
}
function initialize() {
  if (initialized) return
  initialized = true
  let authChanged = false
  supabase.auth.onAuthStateChange((_event, session) => {
    authChanged = true
    window.setTimeout(() => setOwner(session?.user.id || null), 0)
  })
  void supabase.auth.getSession().then(({ data }) => { if (!authChanged) setOwner(data.session?.user.id || null) })
  window.addEventListener('online', refreshParsedSuggestions)
  window.addEventListener('focus', refreshParsedSuggestions)
  window.addEventListener('rr:financial-data-changed', refreshParsedSuggestions)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refreshParsedSuggestions() })
  if (native) void App.addListener('appStateChange', ({ isActive }) => { if (isActive) refreshParsedSuggestions() })
  window.setInterval(() => { if (document.visibilityState === 'visible') refreshParsedSuggestions() }, 20_000)
}
function subscribe(listener: () => void) {
  listeners.add(listener)
  initialize()
  return () => { listeners.delete(listener) }
}
export function dismissParsedSuggestion(item: ParsedSuggestion) {
  if (owner !== item.ownerId) return
  saveDismissals(owner, [...new Set([...pendingDismissals(owner), item.candidateKey])])
  publish({ ...snapshot, items: snapshot.items.filter(candidate => candidate.candidateKey !== item.candidateKey) })
  refreshParsedSuggestions()
}
export function useParsedTransactionSuggestions() {
  return useSyncExternalStore(subscribe, () => snapshot, () => empty)
}

export async function combineParsedSuggestions(first: ParsedSuggestion, second: ParsedSuggestion): Promise<boolean> {
  const currentGeneration = generation
  if (!owner || owner !== first.ownerId || owner !== second.ownerId || !first.synced || !second.synced) return false
  try {
    const { error } = await supabase.rpc('combine_parsed_transaction_suggestions', {
      p_owner_id: owner, p_first_key: first.candidateKey, p_second_key: second.candidateKey,
    })
    if (generation !== currentGeneration) return false
    if (error) throw error
    refreshParsedSuggestions()
    return true
  } catch {
    if (generation === currentGeneration) publish({ ...snapshot, error: 'Could not combine these suggestions. Please reconnect and retry.' })
    return false
  }
}
