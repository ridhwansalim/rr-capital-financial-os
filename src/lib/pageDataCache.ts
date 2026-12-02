type Snapshot<T> = { data: T; updatedAt: number }
type Loaded<T> = Snapshot<T> & { generation: number }
export type PageDataStatus = { key: string; refreshing: boolean; error: string | null; hasSnapshot: boolean; retry: () => void }

/** One authenticated workspace owns this bounded, memory-only cache. */
export function createPageDataCache(ownerId: string, maxEntries = 8, ttlMs = 300_000, now = Date.now) {
  const snapshots = new Map<string, Snapshot<unknown>>()
  const pending = new Map<string, { generation: number; promise: Promise<Loaded<unknown>>; controller: AbortController }>()
  const listeners = new Set<() => void>()
  const statusListeners = new Set<() => void>()
  const statuses = new Map<string, PageDataStatus>()
  const readers = new Map<string, number>()
  let generation = 0, revision = 0
  let status: PageDataStatus | null = null
  const publish = () => { revision++; listeners.forEach(listener => listener()) }
  const cache = {
    ownerId,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } },
    getRevision: () => revision,
    getGeneration: () => generation,
    subscribeStatus(listener: () => void) { statusListeners.add(listener); return () => { statusListeners.delete(listener) } },
    getStatus: () => status,
    setStatus(next: PageDataStatus | null) {
      if (next) statuses.set(next.key, next); else statuses.clear()
      const values = [...statuses.values()]
      status = values.find(value => value.error) || values.find(value => value.refreshing) || null
      statusListeners.forEach(listener => listener())
    },
    clearStatus(key: string) {
      statuses.delete(key)
      const values = [...statuses.values()]
      status = values.find(value => value.error) || values.find(value => value.refreshing) || null
      statusListeners.forEach(listener => listener())
    },
    peek<T>(key: string): Snapshot<T> | undefined {
      const snapshot = snapshots.get(key)
      if (!snapshot) return undefined
      if (now() - snapshot.updatedAt > ttlMs) { snapshots.delete(key); return undefined }
      snapshots.delete(key); snapshots.set(key, snapshot)
      return snapshot as Snapshot<T>
    },
    write<T>(key: string, data: T): Snapshot<T> {
      const snapshot = { data, updatedAt: now() }
      snapshots.delete(key); snapshots.set(key, snapshot)
      while (snapshots.size > maxEntries) snapshots.delete(snapshots.keys().next().value!)
      return snapshot
    },
    hold(key: string) {
      readers.set(key, (readers.get(key) || 0) + 1)
      return () => {
        readers.set(key, Math.max(0, (readers.get(key) || 0) - 1))
        queueMicrotask(() => {
          if (readers.get(key)) return
          const request = pending.get(key)
          pending.delete(key); readers.delete(key)
          request?.controller.abort()
        })
      }
    },
    load<T>(key: string, loader: (signal: AbortSignal) => Promise<T>): Promise<Loaded<T>> {
      const existing = pending.get(key)
      if (existing?.generation === generation) return existing.promise as Promise<Loaded<T>>
      const startedGeneration = generation
      const controller = new AbortController()
      let promise: Promise<Loaded<T>>
      promise = Promise.resolve().then(() => loader(controller.signal)).then(data => {
        const result = { data, updatedAt: now(), generation: startedGeneration }
        if (generation === startedGeneration && pending.get(key)?.promise === promise) {
          snapshots.delete(key); snapshots.set(key, result)
          while (snapshots.size > maxEntries) snapshots.delete(snapshots.keys().next().value!)
        }
        return result
      }).finally(() => { if (pending.get(key)?.promise === promise) pending.delete(key) })
      pending.set(key, { generation: startedGeneration, promise: promise as Promise<Loaded<unknown>>, controller })
      return promise
    },
    invalidate(key?: string) {
      generation++; pending.forEach(request => request.controller.abort()); pending.clear()
      if (key) snapshots.delete(key); else snapshots.clear()
      publish()
    },
    revalidate() { publish() },
    clear() {
      generation++; pending.forEach(request => request.controller.abort()); pending.clear(); readers.clear(); snapshots.clear(); cache.setStatus(null)
    },
  }
  return cache
}
export type PageDataCache = ReturnType<typeof createPageDataCache>
