export type TransactionReference = { kind: 'profile' | 'contact'; id: string; name: string } | { kind: 'new'; name: string }
export type SavedTransactionReference = { transaction_id: string; profile_id: string | null; contact_id: string | null; name: string }
export const MAX_TRANSACTION_REFERENCES = 20

export function referenceKey(reference: TransactionReference) {
  return reference.kind === 'new' ? `new:${reference.name.trim().toLocaleLowerCase()}` : `${reference.kind}:${reference.id}`
}

export function referencePayload(references: TransactionReference[]) {
  return references.map(reference => reference.kind === 'new'
    ? { kind: reference.kind, name: reference.name.trim() }
    : { kind: reference.kind, id: reference.id })
}

export function savedReferencePerson(reference: SavedTransactionReference) {
  return { kind: reference.contact_id ? 'contact' as const : 'profile' as const, id: reference.contact_id || reference.profile_id || '', name: reference.name }
}
