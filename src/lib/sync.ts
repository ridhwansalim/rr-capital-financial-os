import { localDB, type LocalTransaction } from './db'
import { supabase } from './supabase'
import { ensureOfflineRequestId } from './offlineRequestId'
import { discardFailedOutboxItem as discardFailedItem } from './offlineQueueActions'
import { canSyncOfflineItem } from './offlineOwnership'
import { offlineRejectionMessage, OFFLINE_RETRY_MESSAGE } from './offlineErrorMessages'
import { referencePayload } from './transactionReferences'
import { isDefiniteSupabaseRejection, isSupabaseAuthRejection, logSupabaseFailure, serverRetryMessage } from './supabaseDiagnostics'

let activeSync: Promise<void> | null = null
let retryTimer: ReturnType<typeof setTimeout> | null = null
let retryDelayMs = 5_000
const MAX_RETRY_DELAY_MS = 5 * 60_000
export const SUPABASE_REQUEST_TIMEOUT_MS = 10_000

/** Bound client waits while preserving the transaction's idempotency key for retry. */
export function withRequestTimeout<T>(request: PromiseLike<T>, operation: string, timeoutMs = SUPABASE_REQUEST_TIMEOUT_MS): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => reject(Object.assign(
      new Error(`${operation} timed out after ${Math.round(timeoutMs / 1000)} seconds`),
      { code: 'ETIMEDOUT', status: 408 }
    )), timeoutMs)
  })
  return Promise.race([Promise.resolve(request), timeout]).finally(() => {
    if (timeoutId) clearTimeout(timeoutId)
  })
}

export function scheduleOutboxRetry() {
  if (retryTimer || !navigator.onLine) return
  retryTimer = setTimeout(() => {
    retryTimer = null
    void syncOutbox()
  }, retryDelayMs)
  retryDelayMs = Math.min(retryDelayMs * 2, MAX_RETRY_DELAY_MS)
}

export async function postQueuedTransaction(txn: LocalTransaction) {
  if (!txn.request_id) throw new Error('Offline transaction is missing its request ID')
  const { data, error } = await withRequestTimeout(supabase.auth.getSession(), 'Transaction session check')
  const session = data.session
  if (error || !session?.access_token || session.user.id !== txn.owner_id) {
    console.error('[RR_RPC_AUTH_REJECTED] ' + JSON.stringify({
      hasSession: !!session,
      hasBearerToken: !!session?.access_token,
      ownerMatchesSession: !!session && session.user.id === txn.owner_id,
      authErrorCode: error?.status ?? null,
      authErrorMessage: error?.message ?? null,
    }))
    throw Object.assign(new Error('Sign in again to sync this saved transaction.'), { code: 'AUTH_REQUIRED', status: 401 })
  }
  console.info('[RR_RPC_AUTH_CHECK] ' + JSON.stringify({ hasBearerToken: true, ownerMatchesSession: true }))
  if (txn.reference_tags?.length) {
    if (txn.obligation_id || txn.tagged_profile_id || txn.contact_id || txn.new_contact_name) throw new Error('Reference tags must be separate from debt and legacy person links.')
    return withRequestTimeout(supabase.rpc('post_ledger_transaction_with_references', {
      p_request_id: txn.request_id, p_from_account_id: txn.from_account_id, p_to_account_id: txn.to_account_id,
      p_amount: txn.amount, p_fee_amount: txn.fee_amount, p_description: txn.description, p_created_at: txn.created_at,
      p_reference_tags: referencePayload(txn.reference_tags),
    }), 'Transaction submission')
  }
  return withRequestTimeout(supabase.rpc('post_ledger_transaction', {
    p_request_id: txn.request_id,
    p_from_account_id: txn.from_account_id,
    p_to_account_id: txn.to_account_id,
    p_amount: txn.amount,
    p_fee_amount: txn.fee_amount,
    p_description: txn.description,
    p_created_at: txn.created_at,
    p_tagged_profile_id: txn.tagged_profile_id || null,
    p_contact_id: txn.contact_id || null,
    p_obligation_id: txn.obligation_id || null,
    p_new_contact_name: txn.new_contact_name || null
  }), 'Transaction submission')
}

async function runSync() {
  if (!navigator.onLine) return
  try {
    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) {
      console.warn('[RR_SYNC_AUTH_REQUIRED] ' + JSON.stringify({
        hasUser: !!user,
        status: authError?.status ?? null,
        code: authError?.code ?? null,
        message: authError?.message ?? null,
      }))
      return
    }
    let ownedItems = await localDB.outbox.where('owner_id').equals(user.id).toArray()
    if(ownedItems.length){
      const reset=await withRequestTimeout(supabase.rpc('get_financial_reset_state'),'Reset boundary check')
      if(reset.error)throw reset.error
      const cutoff=typeof reset.data==='string'?Date.parse(reset.data):NaN
      if(Number.isFinite(cutoff)){
        const retired=ownedItems.filter(item=>Date.parse(item.queued_at || item.created_at)<cutoff)
        await localDB.outbox.bulkDelete(retired.flatMap(item=>item.id===undefined?[]:[item.id]))
        ownedItems=ownedItems.filter(item=>!retired.includes(item))
        if(retired.length)await localDB.contactCache.delete(user.id)
      }
    }
    console.info('[RR_OUTBOX_LAST_ERRORS] ' + JSON.stringify(ownedItems.map(item => ({
      id: item.id ?? null,
      status: item.sync_status,
      last_error: item.last_error ?? null,
      last_attempt_at: item.last_attempt_at ?? null,
    }))))
    const pending = ownedItems.filter(item => item.sync_status === 'pending')
    if (pending.length === 0) {
      retryDelayMs = 5_000
      return
    }

    for (const txn of pending) {
      // A shared browser can have pending entries for a different login.
      if (!canSyncOfflineItem(txn, user.id) || txn.id === undefined) continue

      // The account can change while this loop is running in another tab.
      // Stop before sending anything under a different session; the database
      // remains the final owner check for the narrow race after this read.
      const { data: { session: currentSession }, error: sessionError } = await supabase.auth.getSession()
      if (sessionError || !canSyncOfflineItem(txn, currentSession?.user.id)) return

      // Assign legacy IDs atomically: two tabs must not create different IDs
      // for one queued transaction, or the server would correctly treat them
      // as two distinct requests.
      const claimed = await ensureOfflineRequestId<LocalTransaction>(localDB, txn.id, user.id)
      if (!claimed?.request_id) continue
      const requestId = claimed.request_id

      const { data: { session: sendSession }, error: sendSessionError } = await supabase.auth.getSession()
      if (sendSessionError || !canSyncOfflineItem(claimed, sendSession?.user.id)) return

      try {
        const result = await postQueuedTransaction({ ...claimed, request_id: requestId })
        const { error } = result
        if (error) {
          const diagnostic = logSupabaseFailure('outbox', error, result.status, result.statusText)
          if (isSupabaseAuthRejection(diagnostic.code, diagnostic.status)) {
            await localDB.outbox.update(txn.id, {
              sync_status: 'pending',
              last_error: 'Sign-in expired. Sign in again to sync this saved entry.',
              last_diagnostic: diagnostic,
              last_attempt_at: new Date().toISOString()
            })
            const refreshed = await supabase.auth.refreshSession()
            if (refreshed.error || !refreshed.data.session) {
              await supabase.auth.signOut()
              break
            }
            scheduleOutboxRetry()
            break
          }
          const needsAttention = isDefiniteSupabaseRejection(diagnostic.code, diagnostic.status)
          await localDB.outbox.update(txn.id, {
            sync_status: needsAttention ? 'failed' : 'pending',
            last_error: needsAttention
              ? offlineRejectionMessage(diagnostic.code)
              : serverRetryMessage(diagnostic.status, diagnostic.code),
            last_diagnostic: diagnostic,
            last_attempt_at: new Date().toISOString()
          })
          if (!needsAttention) {
            scheduleOutboxRetry()
            break
          }
          continue
        }
        await localDB.outbox.delete(txn.id)
        retryDelayMs = 5_000
      } catch (error) {
        let lastDiagnostic: ReturnType<typeof logSupabaseFailure> | null = null
        if (error && typeof error === 'object' && ('code' in error || 'status' in error || 'details' in error)) {
          const diagnostic = logSupabaseFailure('outbox-throw', error)
          lastDiagnostic = diagnostic
          if (isSupabaseAuthRejection(diagnostic.code, diagnostic.status)) {
            await localDB.outbox.update(txn.id, {
              sync_status: 'pending',
              last_error: 'Sign-in expired. Sign in again to sync this saved entry.',
              last_diagnostic: diagnostic,
              last_attempt_at: new Date().toISOString()
            })
            const refreshed = await supabase.auth.refreshSession()
            if (refreshed.error || !refreshed.data.session) await supabase.auth.signOut()
            else scheduleOutboxRetry()
            break
          }
          if (isDefiniteSupabaseRejection(diagnostic.code, diagnostic.status)) {
            await localDB.outbox.update(txn.id, {
              sync_status: 'failed',
              last_error: offlineRejectionMessage(diagnostic.code),
              last_diagnostic: diagnostic,
              last_attempt_at: new Date().toISOString()
            })
            continue
          }
        } else {
          const exception = error instanceof Error ? { name: error.name, message: error.message } : { name: 'UnknownError' }
          console.error('[RR_SYNC_TRANSPORT_EXCEPTION] ' + JSON.stringify(exception))
        }
        await localDB.outbox.update(txn.id, {
          sync_status: 'pending',
          last_error: OFFLINE_RETRY_MESSAGE,
          last_diagnostic: lastDiagnostic,
          last_attempt_at: new Date().toISOString()
        })
        scheduleOutboxRetry()
        break
      }
    }
  } catch (error) {
      if (error && typeof error === 'object' && ('code' in error || 'status' in error || 'details' in error)) {
        logSupabaseFailure('outbox-throw', error)
      } else {
        const exception = error instanceof Error ? { name: error.name, message: error.message } : { name: 'UnknownError' }
        console.error('[RR_SYNC_EXCEPTION] ' + JSON.stringify(exception))
      }
    // Avoid logging error objects from storage/network libraries, which may
    // contain request payloads; only the bounded exception name/message above is emitted.
    console.error('Offline transaction sync stopped')
  }
}

export function syncOutbox(): Promise<void> {
  if (activeSync) return activeSync
  activeSync = runSync().finally(() => { activeSync = null })
  return activeSync
}

export async function retryOutboxItem(id: number, ownerId: string): Promise<void> {
  if (activeSync) await activeSync
  const item = await localDB.outbox.get(id)
  if (!item || item.owner_id !== ownerId) return
  await localDB.outbox.update(id, { sync_status: 'pending', last_error: null })
  await syncOutbox()
}

export async function retryOutboxItems(ids: number[], ownerId: string): Promise<void> {
  if (activeSync) await activeSync
  const uniqueIds = [...new Set(ids.filter(Number.isSafeInteger))]
  await localDB.transaction('rw', localDB.outbox, async () => {
    for (const id of uniqueIds) {
      const item = await localDB.outbox.get(id)
      if (item?.owner_id === ownerId) {
        await localDB.outbox.update(id, { sync_status: 'pending', last_error: null })
      }
    }
  })
  await syncOutbox()
}

export async function discardFailedOutboxItem(id: number, ownerId: string): Promise<boolean> {
  const { data, error } = await supabase.auth.getUser()
  if (error || data.user?.id !== ownerId) throw new Error('Your sign-in changed. Reload the queue and try again.')
  return discardFailedItem<LocalTransaction>(localDB, id, ownerId)
}

window.addEventListener('online', () => { void syncOutbox() })
window.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void syncOutbox()
})
supabase.auth.onAuthStateChange((event) => {
  if (event === 'SIGNED_IN') setTimeout(() => { void syncOutbox() }, 0)
})
void syncOutbox()
