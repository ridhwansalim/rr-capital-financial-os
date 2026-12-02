import { useSyncExternalStore } from 'react'
import {
  clearRecentSearches, getRecentSearches, getServerRecentSearches,
  refreshRecentSearches, rememberSearch, subscribeRecentSearches,
} from '../lib/recentSearches'

/** The same five account-synced searches on web and Android. */
export function useRecentSearches() {
  const recentSearches = useSyncExternalStore(subscribeRecentSearches, getRecentSearches, getServerRecentSearches)
  return { recentSearches, rememberSearch, clearRecentSearches, refreshRecentSearches }
}
