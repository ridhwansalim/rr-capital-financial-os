import { Eye, EyeOff, Loader2 } from 'lucide-react'
import { formatINR } from '../lib/formatCurrency'
import { useVaultBalanceVisibility, VaultBalanceVisibilityProvider } from './VaultBalanceVisibility'

function VaultAmount({ amount, className }: { amount: number; className: string }) {
  const visibility = useVaultBalanceVisibility()!
  const label = visibility.group ? 'all vault balances' : 'vault balance'
  return <span className={`vault-balance-value ${className}`}>
    <span aria-live="polite" aria-label={visibility.revealed ? 'Vault balance revealed' : 'Vault balance hidden'}>{visibility.revealed ? formatINR(amount, 2) : '••••••'}</span>
    <button type="button" className="vault-balance-toggle" onClick={() => visibility.revealed ? visibility.hide() : void visibility.reveal()} disabled={visibility.busy} aria-busy={visibility.busy} aria-pressed={visibility.revealed} aria-label={`${visibility.revealed ? 'Hide' : 'Reveal'} ${label}`} title={`${visibility.revealed ? 'Hide' : 'Reveal'} ${label}`}>
      {visibility.busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : visibility.revealed ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
    </button>
    {!visibility.group && visibility.error && !visibility.pinPrompt && <span role="status" className="vault-visibility-error">{visibility.error}</span>}
  </span>
}

export default function MaskedVaultBalance({ amount, ownerId, className = '' }: { amount: number; ownerId: string; className?: string }) {
  const visibility = useVaultBalanceVisibility()
  if (visibility?.ownerId === ownerId) return <VaultAmount amount={amount} className={className} />
  return <VaultBalanceVisibilityProvider ownerId={ownerId} group={false}><VaultAmount amount={amount} className={className} /></VaultBalanceVisibilityProvider>
}
