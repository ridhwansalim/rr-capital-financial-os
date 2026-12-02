import { supabase } from './supabase'
import type { VaultBalanceMode } from './vaultAccounting'

export type SavingsVault = {
  id: string
  user_id: string
  name: string
  target_date?: string | null
  legacy_goal_id?: string | null
  target_amount: number
  current_balance: number
  balance_mode?: VaultBalanceMode
  opening_balance?: number
  opening_date?: string | null
  color: string
  icon: string
  exclude_from_liquidity: boolean
  created_at: string
  updated_at: string
}

export type SavingsVaultMovement = {
  id: string
  vault_id: string
  transaction_id: string
  account_id: string
  direction: 'contribution' | 'withdrawal'
  amount: number
  created_at: string
}

export async function loadSavingsVaults(): Promise<SavingsVault[]> {
  const { data, error } = await supabase.from('savings_vaults')
    .select('id,user_id,name,target_amount,target_date,legacy_goal_id,current_balance,balance_mode,opening_balance,opening_date,color,icon,exclude_from_liquidity,created_at,updated_at')
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data || []).map(row => ({
    ...row,
    target_amount: Number(row.target_amount || 0),
    current_balance: Number(row.current_balance || 0),
    opening_balance: Number(row.opening_balance || 0),
    exclude_from_liquidity: row.exclude_from_liquidity !== false,
  })) as SavingsVault[]
}

export async function loadSavingsVaultMovements(vaultId: string): Promise<SavingsVaultMovement[]> {
  const { data, error } = await supabase.from('savings_vault_movements')
    .select('id,vault_id,transaction_id,account_id,direction,amount,created_at')
    .eq('vault_id', vaultId).order('created_at', { ascending: false }).limit(20)
  if (error) throw error
  return (data || []).map(row => ({ ...row, amount: Number(row.amount || 0) })) as SavingsVaultMovement[]
}

export async function createSavingsVault(input: Pick<SavingsVault, 'name' | 'target_amount' | 'target_date' | 'color' | 'icon' | 'exclude_from_liquidity'> & { id: string; user_id: string; opening_balance: number; opening_date: string }) {
  const { data, error } = await supabase.rpc('create_savings_vault', {
    p_vault_id: input.id, p_name: input.name, p_balance_mode: 'separate',
    p_opening_balance: input.opening_balance, p_opening_date: input.opening_date,
    p_target_amount: input.target_amount, p_target_date: input.target_date || null,
    p_color: input.color, p_icon: input.icon, p_exclude_from_liquidity: input.exclude_from_liquidity,
  })
  if (error) throw error
  return data as SavingsVault
}

export async function updateSavingsVault(id: string, input: Pick<SavingsVault, 'name' | 'target_amount' | 'target_date' | 'color' | 'icon' | 'exclude_from_liquidity'>) {
  const { error } = await supabase.from('savings_vaults').update(input).eq('id', id)
  if (error) throw error
}

export async function deleteSavingsVault(id: string) {
  const { error } = await supabase.from('savings_vaults').delete().eq('id', id)
  if (error) throw error
}

export async function adjustSavingsVault(input: { vaultId: string; accountId: string; amount: number; direction: 'contribution' | 'withdrawal'; requestId: string }) {
  const { data, error } = await supabase.rpc('adjust_savings_vault_balance', {
    p_vault_id: input.vaultId,
    p_account_id: input.accountId,
    p_amount: input.amount,
    p_direction: input.direction,
    p_request_id: input.requestId,
  })
  if (error) throw error
  return data as string
}

export function dispatchSavingsVaultChange() {
  window.dispatchEvent(new CustomEvent('rr:savings-vaults-changed'))
  window.dispatchEvent(new CustomEvent('rr:financial-data-changed'))
}

export type SavingsVaultHistoryRow = SavingsVaultMovement & { account: {id:string;name:string;type:string} | null }

/** Fetch every movement in bounded pages; do not label a recent slice as totals. */
export async function loadSavingsVaultHistory(vaultId:string, signal:AbortSignal):Promise<SavingsVaultHistoryRow[]> {
  const rows=new Map<string,SavingsVaultHistoryRow>()
  for(let offset=0;;offset+=500){
    if(signal.aborted)throw new DOMException('Aborted','AbortError')
    const {data,error}=await supabase.from('savings_vault_movements')
      .select('id,vault_id,transaction_id,account_id,direction,amount,created_at,account:accounts(id,name,type)')
      .eq('vault_id',vaultId).order('created_at',{ascending:false}).order('id',{ascending:false})
      .range(offset,offset+499).abortSignal(signal)
    if(error)throw error
    const previousSize=rows.size
    for(const row of data || [])rows.set(row.id,{...row,amount:Number(row.amount),account:Array.isArray(row.account)?row.account[0] || null:row.account} as SavingsVaultHistoryRow)
    if((data?.length || 0)<500)break
    if(rows.size===previousSize)throw new Error('Could not load the complete vault history. Please retry.')
  }
  return [...rows.values()]
}

export type SavingsPlanningRow = {id:string;amount:number;contributed_on:string;note:string|null}
/** Historical planning entries are retained, never counted as funded savings. */
export async function loadSavingsPlanningHistory(vaultId:string,signal:AbortSignal):Promise<SavingsPlanningRow[]> {
  const rows:SavingsPlanningRow[]=[]
  for(let offset=0;;offset+=500){
    const {data,error}=await supabase.rpc('list_savings_planning_history',{p_vault_id:vaultId}).range(offset,offset+499).abortSignal(signal)
    if(error)throw error
    rows.push(...(data || []).map((row:SavingsPlanningRow)=>({...row,amount:Number(row.amount)})))
    if((data?.length || 0)<500)break
  }
  return rows
}
