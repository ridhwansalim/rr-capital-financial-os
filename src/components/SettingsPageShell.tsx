import type { ReactNode } from 'react'
import type { RouteDefinition, RoutePlacement } from '../lib/routeRegistry'

/** Compatibility wrapper: module placement no longer adds a second page header.
 * Shortcut changes live in Settings; every enabled module is in All pages. */
export default function SettingsPageShell({ children }: {
  route: RouteDefinition
  placement: RoutePlacement
  onPlacementChange: (placement: RoutePlacement) => void
  children: ReactNode
}) {
  return <>{children}</>
}
