import {useCallback,useState} from 'react'
import {supabase} from '../lib/supabase'
import {usePageOwnerId,usePageSnapshot} from '../lib/pageData'
import {safeCaughtErrorMessage} from '../lib/safeErrorMessages'
import DebtAdjustmentModal,{type DebtAdjustment} from './DebtAdjustmentModal'
export default function DebtAdjustmentApprovals({personId,onResolved}:{personId?:string;onResolved?:()=>void}){
 const viewer=usePageOwnerId(),[review,setReview]=useState<DebtAdjustment|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState('')
 const read=useCallback(async()=>{
  let query=supabase.from('debt_adjustments').select('*').eq('counterparty_profile_id',viewer||'').eq('status','PENDING_APPROVAL').order('created_at')
  if(personId)query=query.eq('initiator_id',personId)
  const result=await query;if(result.error)throw result.error
  const rows=(result.data||[]) as DebtAdjustment[]
  const labels=rows.length?await supabase.rpc('profile_labels',{p_profile_ids:[...new Set(rows.map(r=>r.initiator_id))]}):{data:[],error:null}
  if(labels.error)throw labels.error
  return {rows,names:new Map<string,string>((labels.data||[]).map((p:{id:string;full_name?:string;username?:string})=>[p.id,p.full_name||p.username||'Person']))}
 },[viewer,personId])
 const snapshot=usePageSnapshot(`debt-adjustment-approvals:${personId||'all'}`,read)
 const refresh=()=>{void snapshot.refresh();onResolved?.()}
 const decline=async(row:DebtAdjustment)=>{
  if(!window.confirm('Decline this adjustment? Existing debt balances will stay unchanged.'))return
  setBusy(row.id);setError('');const result=await supabase.rpc('decide_debt_adjustment',{p_adjustment_id:row.id,p_accept:false});setBusy('')
  if(result.error)setError(safeCaughtErrorMessage(result.error,'Could not decline this adjustment.'));else refresh()
 }
 if(!snapshot.data?.rows.length&&!error)return null
 return <section className="surface-panel space-y-3 rounded-2xl p-4"><h2 className="font-bold">Balance adjustments to review</h2>{snapshot.data?.rows.map(row=><div key={row.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-[var(--line)] p-3"><div className="min-w-0 flex-1"><p className="text-sm font-semibold">{snapshot.data?.names.get(row.initiator_id)}</p><p className="text-xs text-[var(--muted)]">Offset {Number(row.offset_amount).toLocaleString('en-IN',{style:'currency',currency:'INR'})} on both sides. No cash moves.</p></div><button type="button" disabled={Boolean(busy)} onClick={()=>setReview(row)} className="rounded-xl bg-[var(--brand-primary)] px-3 py-2 text-xs font-bold text-white">Review</button><button type="button" disabled={Boolean(busy)} onClick={()=>void decline(row)} className="rounded-xl border border-[var(--line)] px-3 py-2 text-xs">Decline</button></div>)}{error&&<p role="alert" className="text-sm text-rose-600">{error}</p>}{review&&<DebtAdjustmentModal open name={snapshot.data?.names.get(review.initiator_id)||'Person'} personId={review.initiator_id} kind="profile" lent={Number(review.borrowed_before)} borrowed={Number(review.lent_before)} pending={review} onClose={()=>setReview(null)} onSuccess={refresh}/>}</section>
}
