import { useState, type FormEvent } from 'react'
import DateInput from './ui/DateInput'
import FinancialModal from './ui/FinancialModal'
import { supabase } from '../lib/supabase'
import { formatIndiaDateInputValue, indiaDateInputToIso } from '../lib/financeDate'
import { safeBackendErrorMessage } from '../lib/safeErrorMessages'

// The fields an audit-safe correction can change. Any ledger row with these fields fits.
export type CorrectableEntry = { id: string; amount: number; description: string | null; created_at: string }

export default function TransactionCorrectionDialog({ transaction, onCancel, onSaved }: { transaction: CorrectableEntry; onCancel: () => void; onSaved: () => void }) {
  const [amount, setAmount] = useState(String(transaction.amount))
  const [description, setDescription] = useState(transaction.description || '')
  const [date, setDate] = useState(() => formatIndiaDateInputValue(transaction.created_at))
  const [reason, setReason] = useState('Corrected data entry')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const save = async (event: FormEvent) => {
    event.preventDefault()
    const value = Number(amount)
    if (!Number.isFinite(value) || value <= 0 || !description.trim() || !reason.trim()) { setError('Enter a valid positive amount, description, and reason.'); return }
    setSaving(true); setError('')
    const { error: correctionError } = await supabase.rpc('correct_ledger_transaction', {
      p_request_id: crypto.randomUUID(), p_transaction_id: transaction.id,
      p_amount: value, p_description: description.trim(), p_created_at: indiaDateInputToIso(date), p_reason: reason.trim(),
    })
    if (correctionError) { setError(safeBackendErrorMessage(correctionError, 'This entry could not be corrected. It may already be linked to another financial workflow or the correction would violate balance rules.')); setSaving(false); return }
    onSaved()
  }
  return <FinancialModal title="Edit entry" eyebrow="Audit-safe correction" description="The old entry is preserved as voided; a corrected entry is posted." onClose={onCancel} busy={saving}>
    <form onSubmit={save} className="fm-form"><div className="fm-body"><div className="fm-grid">
      <label className="fm-field fm-wide">Description<input maxLength={500} value={description} onChange={event => setDescription(event.target.value)} /></label>
      <label className="fm-field">Amount<input type="number" min="0.01" step="0.01" value={amount} onChange={event => setAmount(event.target.value)} /></label>
      <label className="fm-field">Occurrence date<DateInput type="date" required value={date} onChange={event => setDate(event.target.value)} /></label>
      <label className="fm-field fm-wide">Correction reason<input required maxLength={200} value={reason} onChange={event => setReason(event.target.value)} /></label>
    </div>{error && <p role="alert" className="text-sm text-rose-300">{error}</p>}</div>
    <footer className="fm-footer"><button type="button" onClick={onCancel} disabled={saving}>Cancel</button><button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save correction'}</button></footer></form>
  </FinancialModal>
}
