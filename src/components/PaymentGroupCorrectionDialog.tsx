import { useEffect, useState, type FormEvent } from 'react'
import DateInput from './ui/DateInput'
import FinancialModal from './ui/FinancialModal'
import { supabase } from '../lib/supabase'
import { formatIndiaDateInputValue, indiaDateInputToIso } from '../lib/financeDate'
import { safeBackendErrorMessage } from '../lib/safeErrorMessages'

type GroupLine = { line_id: string; line_amount: number; line_description: string | null; line_created_at: string }

const money = (value: number) => `₹${value.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

// Edits every line of a split bill together. Each line is corrected through the audit-safe
// correction, so the original lines remain in history as voided.
export default function PaymentGroupCorrectionDialog({ transactionId, onCancel, onSaved }: { transactionId: string; onCancel: () => void; onSaved: () => void }) {
  const [lines, setLines] = useState<GroupLine[] | null>(null)
  const [amounts, setAmounts] = useState<Record<string, string>>({})
  const [description, setDescription] = useState('')
  const [date, setDate] = useState('')
  const [reason, setReason] = useState('Corrected split')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const { data, error: loadError } = await supabase.rpc('payment_group_lines', { p_transaction_id: transactionId } as never)
      if (cancelled) return
      if (loadError) { setError(safeBackendErrorMessage(loadError, 'This split could not be loaded.')); return }
      const rows = ((data || []) as GroupLine[]).map(row => ({ ...row, line_amount: Number(row.line_amount) }))
      setLines(rows)
      setAmounts(Object.fromEntries(rows.map(row => [row.line_id, String(row.line_amount)])))
      setDescription(rows[0]?.line_description || '')
      setDate(rows[0] ? formatIndiaDateInputValue(rows[0].line_created_at) : '')
    })()
    return () => { cancelled = true }
  }, [transactionId])

  const newTotal = (lines || []).reduce((sum, line) => sum + (Number(amounts[line.line_id]) || 0), 0)
  const oldTotal = (lines || []).reduce((sum, line) => sum + line.line_amount, 0)

  const save = async (event: FormEvent) => {
    event.preventDefault()
    if (!lines?.length) return
    const values = lines.map(line => ({ transaction_id: line.line_id, amount: Number(amounts[line.line_id]) }))
    if (values.some(value => !Number.isFinite(value.amount) || value.amount <= 0)) { setError('Every split amount must be a positive number.'); return }
    if (!description.trim() || !reason.trim() || !date) { setError('Enter a description, a date and a reason.'); return }
    setSaving(true)
    setError('')
    const { error: correctionError } = await supabase.rpc('correct_payment_group', {
      p_request_id: crypto.randomUUID(),
      p_transaction_id: transactionId,
      p_lines: values,
      p_description: description.trim(),
      p_created_at: indiaDateInputToIso(date),
      p_reason: reason.trim(),
    } as never)
    if (correctionError) {
      setError(safeBackendErrorMessage(correctionError, 'This split could not be corrected. Some of its lines may already be linked to another financial workflow.'))
      setSaving(false)
      return
    }
    onSaved()
  }

  return <FinancialModal title="Edit split" eyebrow="Audit-safe correction" description="Every line is corrected together. The original lines are kept as voided." onClose={onCancel} busy={saving}>
    <form onSubmit={save} className="fm-form"><div className="fm-body">
      {!lines && !error && <p className="text-sm text-slate-400">Loading split...</p>}
      {lines && <>
        <div className="fm-grid">
          <label className="fm-field fm-wide">Description (all lines)<input maxLength={500} value={description} onChange={event => setDescription(event.target.value)} /></label>
          <label className="fm-field">Occurrence date<DateInput type="date" required value={date} onChange={event => setDate(event.target.value)} /></label>
          <label className="fm-field fm-wide">Correction reason<input required maxLength={200} value={reason} onChange={event => setReason(event.target.value)} /></label>
        </div>
        <div className="space-y-2">
          {lines.map((line, index) => <label key={line.line_id} className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/10 px-3 py-2 text-sm text-slate-200">
            <span className="min-w-0 truncate">Line {index + 1} &middot; was {money(line.line_amount)}</span>
            <input aria-label={`Amount for line ${index + 1}`} type="number" min="0.01" step="0.01" value={amounts[line.line_id] ?? ''} onChange={event => setAmounts(current => ({ ...current, [line.line_id]: event.target.value }))} disabled={saving} className="w-32 rounded-lg border border-white/10 bg-black/30 px-2 py-1.5 text-right text-white" />
          </label>)}
        </div>
        <p className="text-xs text-slate-300">New total {money(newTotal)} (was {money(oldTotal)})</p>
      </>}
      {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
    </div>
    <footer className="fm-footer"><button type="button" onClick={onCancel} disabled={saving}>Cancel</button><button type="submit" disabled={saving || !lines?.length}>{saving ? 'Saving...' : 'Save split'}</button></footer></form>
  </FinancialModal>
}
