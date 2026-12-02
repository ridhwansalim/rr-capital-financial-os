import {useEffect,useRef,useState} from 'react'
import {Loader2,Scale} from 'lucide-react'
import FinancialModal from './ui/FinancialModal'
import {ModalPresence} from './ui/ModalSelectionMotion'
import {supabase} from '../lib/supabase'
import {safeCaughtErrorMessage} from '../lib/safeErrorMessages'

export type DebtAdjustment = {id:string;initiator_id:string;counterparty_profile_id:string|null;contact_id:string|null;lent_before:number;borrowed_before:number;offset_amount:number;status:string;created_at:string;entries:Array<{id:string;before:number;amount:number;direction:string;description:string}>}
const money=(value:number)=>`\u20B9${Number(value).toLocaleString('en-IN',{maximumFractionDigits:2})}`
export default function DebtAdjustmentModal({open,onClose,onSuccess,name,personId,kind,lent,borrowed,pending}:{open:boolean;onClose:()=>void;onSuccess:()=>void;name:string;personId:string;kind:'contact'|'profile';lent:number;borrowed:number;pending?:DebtAdjustment}) {
 const [step,setStep]=useState(0),[ack,setAck]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('')
 const request=useRef('')
 useEffect(()=>{if(open){setStep(0);setAck(false);setError('');request.current=crypto.randomUUID()}},[open,personId,pending?.id])
 const offset=Math.min(lent,borrowed),valid=offset>0
 const submit=async()=>{
  if(!ack||step!==1||!valid||busy)return
  setBusy(true);setError('')
  try{
   const result=pending?await supabase.rpc('decide_debt_adjustment',{p_adjustment_id:pending.id,p_accept:true}):await supabase.rpc('request_debt_adjustment',{p_request_id:request.current,p_kind:kind,p_person_id:personId,p_expected_lent:lent,p_expected_borrowed:borrowed})
   if(result.error)throw result.error
   if(result.data==='STALE'){onSuccess();setError('Balances changed after this request. This adjustment is now marked stale. Close it and review a new adjustment.');return}
   onSuccess();onClose()
  }catch(e){setError(safeCaughtErrorMessage(e,'Adjustment could not be saved. Refresh the balances and try again.'))}finally{setBusy(false)}
 }
 if(!open)return null
 return <FinancialModal title={pending?'Review adjustment':'Adjust balances'} eyebrow="Non-cash offset" description={name} onClose={onClose} busy={busy} motionKey={String(step)}>
  <div className="fm-body">
   <p className="text-sm text-[var(--muted)]">Offset {money(offset)} from both sides. The smaller balance becomes zero; the remaining debt stays outstanding.</p>
   <div className="fm-grid">{[{label:'Owed to you',before:lent},{label:'You owe',before:borrowed}].map(item=><div key={item.label} className="rounded-2xl border border-[var(--line)] bg-[var(--surface-soft)] p-4"><p className="text-xs text-[var(--muted)]">{item.label}</p><p className="mt-2 text-sm text-[var(--muted)]">{money(item.before)} <span aria-hidden="true">&rarr;</span> <strong className="text-lg text-[var(--ink)]">{money(item.before-offset)}</strong></p></div>)}</div>
   <div className="fm-notice"><Scale className="mb-2 h-5 w-5"/><p>No money is transferred. Existing debt balances are reduced, and the adjustment remains in history. Original entries are kept. This does not count as a bank EMI payment or advance installment counters.</p>{kind==='profile'&&!pending&&<p className="mt-2 font-semibold">Balances change only after this person approves in Notifications.</p>}</div>
   {pending&&<div className="rounded-xl border border-[var(--line)] p-3 text-xs text-[var(--muted)]">{pending.entries.map(e=><p key={e.id} className="flex justify-between gap-3 py-1"><span>{e.description}</span><strong>{money(e.amount)}</strong></p>)}</div>}
   <ModalPresence show={step===1}><div className="fm-notice"><p className="font-semibold">Final confirmation: the offset cannot be undone with a simple toggle. A correction would require a separate recorded adjustment.</p><label className="mt-3 flex items-start gap-2"><input type="checkbox" checked={ack} onChange={e=>setAck(e.target.checked)}/><span>I understand the balances shown above and want to continue.</span></label></div></ModalPresence>
   {error&&<p role="alert" className="text-sm text-rose-600">{error}</p>}
  </div>
  <footer className="fm-footer"><button type="button" onClick={()=>step===1?setStep(0):onClose()} disabled={busy}>{step===1?'Back':'Cancel'}</button>{step===0?<button type="button" className="fm-primary" disabled={!valid} onClick={()=>setStep(1)}>Confirm adjustment</button>:<button type="button" className="fm-primary" disabled={!ack||busy||!valid} onClick={()=>void submit()}>{busy?<Loader2 className="h-4 w-4 animate-spin"/>:pending?'Approve offset':kind==='profile'?'Send for approval':`Yes, offset ${money(offset)}`}</button>}</footer>
 </FinancialModal>
}
