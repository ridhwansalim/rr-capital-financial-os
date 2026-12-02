import {useLayoutEffect, useState, type ReactNode} from 'react'
import {ModalPresence} from './ModalSelectionMotion'

/** Retain native details/summary semantics while real content finishes its exit. */
export default function ModalDisclosure({summary,children,className='',open,onOpenChange}:{summary:ReactNode;children:ReactNode;className?:string;open?:boolean;onOpenChange?:(open:boolean)=>void}){
  const [local,setLocal]=useState(open ?? false),[retained,setRetained]=useState(open ?? false)
  const expanded=open ?? local
  const change=(next:boolean)=>{if(!next)setRetained(true);setLocal(next);onOpenChange?.(next)}
  useLayoutEffect(()=>{if(expanded)setRetained(true)},[expanded])
  return <details className={className} open={expanded || retained} data-fm-disclosure-expanded={expanded}>
    <summary aria-expanded={expanded} onClick={event=>{event.preventDefault();change(!expanded)}}>{summary}</summary>
    <ModalPresence show={expanded} flowExit onExitComplete={()=>setRetained(false)}>{children}</ModalPresence>
  </details>
}
