import { useCallback, useEffect, useState } from 'react'
import { Check, X, Users } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { formatIndiaDateTime } from '../lib/financeDate'

type Invite = { id: string; account_id: string; account_name: string; inviter_name: string; created_at: string }

export default function JointAccountInvitations({ onCountChange }: { onCountChange?: (count: number) => void }) {
  const [invites, setInvites] = useState<Invite[]>([])
  const [busyId, setBusyId] = useState('')
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const { data, error: loadError } = await supabase.rpc('list_pending_account_invites')
    if (loadError) {
      setError('Could not load joint account invitations.')
      return
    }
    const rows = (data || []) as Invite[]
    setInvites(rows)
    setError('')
    onCountChange?.(rows.length)
  }, [onCountChange])

  useEffect(() => {
    void load()
    const refresh = () => { void load() }
    window.addEventListener('rr:financial-data-changed', refresh)
    return () => window.removeEventListener('rr:financial-data-changed', refresh)
  }, [load])

  const respond = async (invite: Invite, action: 'accept' | 'decline') => {
    setBusyId(invite.id)
    setError('')
    const { error: responseError } = await supabase.rpc(action === 'accept' ? 'accept_account_invite' : 'decline_account_invite', { p_account_member_id: invite.id })
    setBusyId('')
    if (responseError) {
      setError(responseError.message || 'Could not update this invitation.')
      return
    }
    window.dispatchEvent(new Event('rr:financial-data-changed'))
    await load()
  }

  if (!invites.length && !error) return null
  return <section aria-label="Joint account invitations" className="surface-panel rounded-2xl border border-[var(--brand-primary)]/30 p-4">
    <h2 className="mb-3 flex items-center gap-2 font-bold"><Users className="h-4 w-4 text-[var(--brand-primary)]" />Joint account invitations</h2>
    {error && <p role="alert" className="mb-3 text-sm text-rose-500">{error}</p>}
    <div className="space-y-2">{invites.map(invite => <div key={invite.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[var(--surface)]/60 p-3">
      <div className="min-w-0"><p className="text-sm font-semibold">{invite.inviter_name} invited you to share “{invite.account_name}”</p><p className="text-xs text-[var(--muted)]">The account and ledger stay private until you accept.</p><p className="mt-1 text-[10px] text-[var(--muted)]">Requested {formatIndiaDateTime(invite.created_at)}</p></div>
      <div className="flex shrink-0 items-center gap-2"><button type="button" disabled={busyId === invite.id} onClick={() => void respond(invite, 'decline')} className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line)] px-3 py-2 text-xs font-bold text-[var(--muted)] disabled:opacity-50"><X className="h-3.5 w-3.5" />Decline</button><button type="button" disabled={busyId === invite.id} onClick={() => void respond(invite, 'accept')} className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--brand-primary)] px-3 py-2 text-xs font-bold text-white disabled:opacity-50"><Check className="h-3.5 w-3.5" />{busyId === invite.id ? 'Saving…' : 'Accept'}</button></div>
    </div>)}</div>
  </section>
}
