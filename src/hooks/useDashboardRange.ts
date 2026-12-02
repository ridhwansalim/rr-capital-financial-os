import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { buildCashFlowBuckets } from '../lib/dashboardCashFlow'
import { indiaDateExclusiveEndToIso, indiaDateStartToIso, toIndiaDateInputValue } from '../lib/financeDate'
import { usePageDataCache } from '../lib/pageData'

type Snapshot = { start: string; end: string; transactions: any[] }
type RangeCache = { owner: string | null; revision: number; rows: Snapshot[] }
function displaySnapshot(snapshot: Snapshot, start: string, end: string) {
  const from = Date.parse(indiaDateStartToIso(start)), to = Date.parse(indiaDateExclusiveEndToIso(end))
  const transactions = snapshot.transactions.filter(tx => { const at = Date.parse(tx.created_at); return at >= from && at < to })
  const flow = buildCashFlowBuckets(transactions.map(tx => ({ ...tx, date: toIndiaDateInputValue(new Date(tx.created_at)) })), start, end)
  return { transactions, buckets: flow.buckets, granularity: flow.granularity, loadedRange: { start, end }, loading: false, error: null as string | null }
}
export function useDashboardRange(ownerId: string | null, revision: number, start: string, end: string) {
  const pageCache = usePageDataCache()
  const restored = pageCache.peek<RangeCache>('dashboard:ranges')?.data
  const cache = useRef<RangeCache>(restored?.owner === ownerId ? { owner: ownerId, revision, rows: [...restored.rows] } : { owner: null, revision: -1, rows: [] })
  const refreshRestored = useRef(Boolean(restored?.owner === ownerId))
  const [state, setState] = useState(() => {
    const snapshot = cache.current.rows.find(row => row.start <= start && row.end >= end)
    return snapshot ? displaySnapshot(snapshot, start, end) : { transactions: [] as any[], buckets: buildCashFlowBuckets([], start, end).buckets, granularity: 'day' as 'day' | 'month', loadedRange: null as { start: string; end: string } | null, loading: true, error: null as string | null }
  })
  useEffect(() => {
    if (!ownerId) return
    let cancelled = false
    const controller = new AbortController()
    const changedOwner = cache.current.owner !== ownerId
    if (changedOwner || cache.current.revision !== revision) cache.current = { owner: ownerId, revision, rows: [] }
    const epoch = cache.current
    const generation = pageCache.getGeneration()
    const revalidateOnMount = refreshRestored.current
    refreshRestored.current = false
    const find = (from: string, to: string) => epoch.rows.find(row => row.start <= from && row.end >= to)
    const commit = (snapshot: Snapshot) => {
      if (cancelled || generation !== pageCache.getGeneration()) return
      setState(displaySnapshot(snapshot, start, end))
    }
    const load = async (from: string, to: string) => {
      const transactions: any[] = []
      for (let offset = 0; ; offset += 1000) {
        const { data, error } = await supabase.from('transactions')
          .select('id, amount, fee_amount, from_account_id, to_account_id, savings_vault_movement_id, created_at, description, tagged_profile_id, contact_id, category_id')
          .eq('owner_id', ownerId).eq('status', 'COMPLETED')
          .gte('created_at', indiaDateStartToIso(from)).lt('created_at', indiaDateExclusiveEndToIso(to))
          .order('created_at', { ascending: true }).order('id', { ascending: true }).range(offset, offset + 999).abortSignal(controller.signal)
        if (error) throw error
        if (cancelled) throw new Error('Range cancelled')
        transactions.push(...(data || []).filter(tx => !tx.savings_vault_movement_id))
        if ((data || []).length < 1000) break
      }
      const profiles = [...new Set(transactions.flatMap(tx => tx.tagged_profile_id ? [tx.tagged_profile_id] : []))]
      const contacts = [...new Set(transactions.flatMap(tx => tx.contact_id ? [tx.contact_id] : []))]
      const categories = [...new Set(transactions.flatMap(tx => tx.category_id ? [tx.category_id] : []))]
      const [p, c, k] = await Promise.all([
        profiles.length ? supabase.rpc('profile_labels', { p_profile_ids: profiles }).abortSignal(controller.signal) : Promise.resolve({ data: [] }),
        contacts.length ? supabase.from('contacts').select('id, name').in('id', contacts).abortSignal(controller.signal) : Promise.resolve({ data: [] }),
        categories.length ? supabase.from('transaction_categories').select('id, name').in('id', categories).abortSignal(controller.signal) : Promise.resolve({ data: [] }),
      ])
      if (cancelled) throw new Error('Range cancelled')
      const labels = new Map<string, string>()
      p.data?.forEach((row: any) => labels.set(row.id, row.full_name || row.username || 'User'))
      c.data?.forEach((row: any) => labels.set(row.id, row.name))
      k.data?.forEach((row: any) => labels.set('category:' + row.id, row.name))
      const snapshot = { start: from, end: to, transactions: transactions.map(tx => ({ ...tx, categoryName: tx.category_id ? labels.get('category:' + tx.category_id) || 'Uncategorized' : null, counterpartyName: labels.get(tx.tagged_profile_id || tx.contact_id) })) }
      if (cache.current === epoch && generation === pageCache.getGeneration()) {
        epoch.rows = epoch.rows.filter(row => !(from <= row.start && to >= row.end))
        epoch.rows.push(snapshot)
        if (epoch.rows.length > 6) epoch.rows.shift()
        pageCache.write('dashboard:ranges', { ...epoch, rows: [...epoch.rows] })
      }
      return snapshot
    }
    const run = async () => {
      try {
        if (!start || !end || start > end) throw new Error('Invalid range')
        const cached = find(start, end)
        if (cached) {
          commit(cached)
          if (revalidateOnMount) {
            epoch.rows = []
            commit(await load(start, end))
          }
        }
        else {
          setState(old => ({ ...old, ...(changedOwner ? { transactions: [], buckets: [], loadedRange: null } : {}), loading: true, error: null }))
          commit(await load(start, end))
        }
      } catch {
        if (!cancelled) setState(old => ({ ...old, loading: false, error: 'Could not load this date range. Please retry.' }))
      }
    }
    // Warm the four common presets after foreground work settles. The same
    // owner/revision cache serves both dashboard presentations, never storage.
    let warm = 0
    void run().then(() => {
      if (cancelled) return
      warm = window.setTimeout(() => {
        const today = toIndiaDateInputValue(), yearStart = today.slice(0, 4) + '-01-01'
        const thirtyDaysAgo = new Date(today + 'T12:00:00+05:30')
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 29)
        const earliest = [yearStart, toIndiaDateInputValue(thirtyDaysAgo)].sort()[0]
        if (!find(earliest, today) && !cancelled) void load(earliest, today).catch(() => {})
      }, 600)
    })
    return () => { cancelled = true; controller.abort(); clearTimeout(warm) }
  }, [pageCache, ownerId, revision, start, end])
  return state
}
