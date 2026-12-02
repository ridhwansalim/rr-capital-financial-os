import { loadSavingsVaults } from '../lib/savingsVaults'
import { usePageOwnerId, usePageSnapshot } from '../lib/pageData'
import { vaultFinancialPosition } from '../lib/vaultAccounting'

export function useSavingsVaults() {
  const ownerId=usePageOwnerId()
  // Only recorded rows are reused. PIN/biometric verification and reveal state
  // remain in their existing protected UI and are never stored in this cache.
  const {data:vaults=[],isLoading:loading,error,refresh}=usePageSnapshot('vaults:metadata',loadSavingsVaults)
  const excludedBalance=vaults.reduce((sum,vault)=>sum+(vault.exclude_from_liquidity?vault.current_balance:0),0)
  return {ownerId,vaults,excludedBalance,position:vaultFinancialPosition(vaults,0),loading,error,refresh}
}
