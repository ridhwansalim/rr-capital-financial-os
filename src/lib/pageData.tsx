import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { createPageDataCache, type PageDataCache } from './pageDataCache'
import './page-data.css'

const PageDataContext = createContext<PageDataCache | null>(null)
export function usePageOwnerId() { return useContext(PageDataContext)?.ownerId || null }
export function usePageDataCache() {
  const cache = useContext(PageDataContext)
  if (!cache) throw new Error('Page data requires an authenticated workspace')
  return cache
}
export function usePageDataRevision() {
  const cache = usePageDataCache()
  return useSyncExternalStore(cache.subscribe, cache.getRevision, cache.getRevision)
}

function PageDataStatus({ cache }: { cache: PageDataCache }) {
  const status = useSyncExternalStore(cache.subscribeStatus, cache.getStatus, cache.getStatus)
  if (!status || (!status.refreshing && !status.error)) return null
  return createPortal(<div className="page-data-status" role="status" aria-live="polite" data-page-refresh={status.error ? 'error' : 'updating'}>
    {status.error ? <><span>{status.hasSnapshot ? 'Could not update. Showing last loaded data.' : 'Could not load page data.'}</span><button type="button" onClick={status.retry}>Retry</button></> : <><span className="page-data-status-dot" /><span>Updating…</span></>}
  </div>, document.body)
}

export function PageDataProvider({ ownerId, children }: { ownerId: string; children: ReactNode }) {
  const [cache] = useState(() => createPageDataCache(ownerId))
  const lifecycle = useRef(0)
  useEffect(() => {
    const lifecycleId = ++lifecycle.current
    let queued = false
    const invalidate = () => {
      if (queued) return
      queued = true
      queueMicrotask(() => { queued = false; if (lifecycle.current === lifecycleId) cache.invalidate() })
    }
    const revalidate = () => { if (document.visibilityState === 'visible') cache.revalidate() }
    const profileReset = (event: Event) => { if ((event as CustomEvent<{ ownerId: string }>).detail?.ownerId === ownerId) cache.clear() }
    const changes = ['rr:financial-data-changed', 'rr:savings-vaults-changed', 'rr:features-changed', 'rr:contacts-changed', 'rr:page-data-mutated']
    changes.forEach(event => window.addEventListener(event, invalidate))
    window.addEventListener('rr:profile-reset', profileReset)
    window.addEventListener('focus', revalidate); window.addEventListener('online', revalidate)
    return () => {
      changes.forEach(event => window.removeEventListener(event, invalidate))
      window.removeEventListener('rr:profile-reset', profileReset)
      window.removeEventListener('focus', revalidate); window.removeEventListener('online', revalidate)
      // StrictMode replays effects without ending the workspace. Real unmounts
      // clear financial snapshots and invalidate every outstanding response.
      queueMicrotask(() => { if (lifecycle.current === lifecycleId) cache.clear() })
    }
  }, [cache, ownerId])
  return <PageDataContext.Provider value={cache}>{children}<PageDataStatus cache={cache} /></PageDataContext.Provider>
}

export function usePageSnapshot<T>(key: string, loader: (signal: AbortSignal) => Promise<T>, enabled = true) {
  const cache = useContext(PageDataContext)
  if (!cache) throw new Error('Page data requires an authenticated workspace')
  const revision = useSyncExternalStore(cache.subscribe, cache.getRevision, cache.getRevision)
  const [state, setState] = useState(() => ({ key, snapshot: cache.peek<T>(key), error: null as string | null }))
  const stateRef = useRef(state)
  const instance = useId()
  const statusKey = `${key}:${instance}`
  stateRef.current = state
  const refresh = useCallback(() => {
    cache.revalidate()
    return cache.load(key, loader).catch(() => undefined)
  }, [cache, key, loader])
  const mutate = useCallback((update: (current: T) => T) => {
    const current = stateRef.current
    if (current.key !== key || !current.snapshot) return
    const snapshot = cache.write(key, update(current.snapshot.data))
    setState({ key, snapshot, error: null })
  }, [cache, key])
  useEffect(() => {
    if (!enabled) return
    let active = true
    const release = cache.hold(key)
    const snapshot = cache.peek<T>(key) || (stateRef.current.key === key ? stateRef.current.snapshot : undefined)
    const generation = cache.getGeneration()
    setState(current => ({ key, snapshot: current.key === key ? current.snapshot || snapshot : snapshot, error: null }))
    cache.setStatus({ key: statusKey, refreshing: Boolean(snapshot), hasSnapshot: Boolean(snapshot), error: null, retry: refresh })
    void cache.load(key, loader).then(result => {
      if (!active || result.generation !== cache.getGeneration()) return
      setState({ key, snapshot: result, error: null }); cache.clearStatus(statusKey)
    }).catch(error => {
      if (!active || generation !== cache.getGeneration()) return
      const message = error instanceof Error ? error.message : 'Could not refresh page data.'
      setState(current => ({ ...current, error: message }))
      cache.setStatus({ key: statusKey, refreshing: false, hasSnapshot: Boolean(snapshot), error: message, retry: refresh })
    })
    return () => { active = false; release(); cache.clearStatus(statusKey) }
  }, [cache, key, statusKey, loader, enabled, revision, refresh])
  const current = state.key === key ? state : { key, snapshot: cache.peek<T>(key), error: null }
  return { data: current.snapshot?.data, isLoading: !current.snapshot && !current.error, error: current.error, refresh, mutate }
}
