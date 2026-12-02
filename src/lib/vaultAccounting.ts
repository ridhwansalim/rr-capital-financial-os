export type VaultBalanceMode = 'separate'
type VaultPosition = {balance_mode?: VaultBalanceMode; current_balance: number; exclude_from_liquidity: boolean}

/** Vault assets are distinct from account balances; transfers move money between them. */
export function vaultFinancialPosition(vaults: readonly VaultPosition[], accountLiquidity: number) {
  let separateAssets = 0, separateSpendable = 0, separateReserved = 0
  for (const vault of vaults) {
    const balance = Math.max(0, Number(vault.current_balance) || 0)
    separateAssets += balance
    if (vault.exclude_from_liquidity) separateReserved += balance
    else separateSpendable += balance
  }
  return {
    separateAssets, separateSpendable, accountEarmarks:0,
    reservedBalance: separateReserved,
    spendableBalance: accountLiquidity + separateSpendable,
    earmarkShortfall:0,
  }
}
