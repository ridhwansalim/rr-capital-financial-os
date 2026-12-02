// Vault selectors share the transfer UI; their IDs are never account foreign keys.
export const vaultChoice = (id: string) => `vault:${id}`
export const isVaultChoice = (value: string) => value.startsWith('vault:')
export const isLiquidVaultAccount = (account: {type: string}) => ['bank', 'cash', 'wallet'].includes(account.type.toLowerCase())

export function resolveVaultTransfer(from: string, to: string, ownerId: string, accounts: Array<{id:string;type:string;opening_date?:string|null}>, vaults: Array<{id:string;user_id:string}>) {
  const fromVault = isVaultChoice(from), toVault = isVaultChoice(to)
  if (!fromVault && !toVault) return null
  if (fromVault && toVault) throw new Error('Choose one account and one savings vault.')
  const vaultId = (fromVault ? from : to).slice(6)
  const vault = vaults.find(item => item.id === vaultId && item.user_id === ownerId)
  const account = accounts.find(item => item.id === (fromVault ? to : from))
  if (!vault) throw new Error('This savings vault is unavailable. Close and reopen the form.')
  if (!account || !isLiquidVaultAccount(account)) throw new Error('Choose a bank, cash, or wallet account for a vault transfer.')
  return {vaultId, accountId:account.id, direction:fromVault ? 'withdrawal' as const : 'contribution' as const, account}
}

// Keep an unresolved attempt across modal close/reopen, without persisting
// financial drafts to storage. Owner ID is part of every caller's intent key.
const pendingRequests = new Map<string,string>()
export function vaultTransferRequestId(key: string) {
  let id = pendingRequests.get(key)
  if (!id) { id = crypto.randomUUID(); pendingRequests.set(key,id) }
  return id
}
export function completeVaultTransferRequest(key: string, id: string) {
  if (pendingRequests.get(key) === id) pendingRequests.delete(key)
}
