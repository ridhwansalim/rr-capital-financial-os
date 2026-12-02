import { ROUTE_REGISTRY, findRoute } from './routeRegistry'
import type { FeatureFlags } from './optionalFeatures'

export const NAVIGATION_GROUPS = [
  { title: 'Daily work', paths: ['/', '/ledger', '/accounts', '/calendar'] },
  { title: 'Commitments', paths: ['/chittis', '/debts'] },
  { title: 'Planning & insights', paths: ['/adviser', '/reports', '/budgets', '/financial-health'] },
  { title: 'Resources & tools', paths: ['/vaults', '/contacts', '/calculators', '/shopping-lists'] },
  { title: 'Utilities', paths: ['/notifications', '/offline', '/settings'] },
] as const

export function navigationRoute(pathname: string) {
  if (/^\/vaults\/[^/]+\/?$/.test(pathname)) return findRoute('/vaults')!
  if (/^\/accounts\/[^/]+\/?$/.test(pathname)) return findRoute('/accounts')!
  if (/^\/customers\/[^/]+\/?$/.test(pathname)) return findRoute('/contacts')!
  return findRoute(pathname) || findRoute('/')!
}

export function navigationRoutes(flags: FeatureFlags) {
  return ROUTE_REGISTRY.filter(route => (!route.utility || route.path === '/notifications') && (!route.optionalFeature || flags[route.optionalFeature]))
}
