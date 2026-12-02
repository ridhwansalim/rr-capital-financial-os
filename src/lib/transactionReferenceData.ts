import { supabase } from './supabase'
import type { SavedTransactionReference } from './transactionReferences'

export async function loadTransactionReferences(signal?: AbortSignal): Promise<SavedTransactionReference[]> {
  const rows: SavedTransactionReference[] = []
  // PostgREST caps responses; retain all links in larger account histories.
  for (let offset = 0; ; offset += 1000) {
    const request = supabase.rpc('list_transaction_reference_tags').range(offset, offset + 999)
    const { data, error } = await (signal ? request.abortSignal(signal) : request)
    if (error) throw error
    rows.push(...((data || []) as SavedTransactionReference[]))
    if (!data || data.length < 1000) return rows
  }
}
