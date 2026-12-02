import { forwardRef, lazy, Suspense, useEffect, useRef, useState, type InputHTMLAttributes } from 'react'
import { CalendarDays, Loader2 } from 'lucide-react'
import FinancialModal from './FinancialModal'
import { toIndiaDateInputValue } from '../../lib/financeDate'
import '../../styles/platform-inputs.css'
const DateCalendar=lazy(()=>import('./DateCalendar'))
export default forwardRef<HTMLInputElement,InputHTMLAttributes<HTMLInputElement>>(function DateInput(props,forwardedRef){
  const input=useRef<HTMLInputElement|null>(null), shell=useRef<HTMLSpanElement>(null)
  const [open,setOpen]=useState(false)
  const {onClick,onKeyDown,...rest}=props
  const unavailable=Boolean(props.disabled || props.readOnly)
  const show=()=>{if(!unavailable)setOpen(true)}
  useEffect(()=>{
    const element=input.current, wrapper=shell.current
    if(!element || !wrapper)return
    const column=wrapper.closest('.fm-date,.cash-flow-date-field,label,.fm-field,.account-create-field') || (wrapper.parentElement?.querySelectorAll('input').length===1?wrapper.parentElement:wrapper)
    const doubleClick=(event:Event)=>{if(unavailable)return;event.preventDefault();event.stopPropagation();setOpen(true)}
    column?.addEventListener('dblclick',doubleClick)
    return()=>column?.removeEventListener('dblclick',doubleClick)
  },[unavailable])
  useEffect(()=>{if(unavailable)setOpen(false)},[unavailable])
  const select=(value:string)=>{
    const element=input.current
    if(!element || unavailable)return
    if((props.min && value && value<String(props.min)) || (props.max && value && value>String(props.max)))return
    // Use the actual input and React's native value tracking, preserving every
    // caller's validation, date keys and controlled onChange behavior.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(element,value)
    element.dispatchEvent(new Event('input',{bubbles:true}))
    element.dispatchEvent(new Event('change',{bubbles:true}))
    setOpen(false)
  }
  const value=String(props.value ?? props.defaultValue ?? '')
  const today=toIndiaDateInputValue()
  const todayAllowed=(!props.min || today>=String(props.min)) && (!props.max || today<=String(props.max))
  return <span ref={shell} className="app-date-input">
    <input {...rest} type="date" data-app-date-input ref={element=>{input.current=element;if(typeof forwardedRef==='function')forwardedRef(element);else if(forwardedRef)forwardedRef.current=element}} onClick={event=>{onClick?.(event);event.preventDefault()}} onKeyDown={event=>{onKeyDown?.(event);if(!event.defaultPrevented && ((event.altKey && event.key==='ArrowDown') || event.key==='F4')){event.preventDefault();show()}}}/>
    <button type="button" className="app-date-calendar-button" aria-label="Open calendar" title="Open calendar" disabled={unavailable} onClick={event=>{event.preventDefault();event.stopPropagation();show()}}><CalendarDays size={17}/></button>
    {open && <FinancialModal title="Choose date" eyebrow="Calendar" onClose={()=>setOpen(false)} className="financial-modal--date-picker"><Suspense fallback={<div className="fm-body app-calendar-loading"><Loader2 className="animate-spin"/></div>}><DateCalendar value={value} min={props.min?String(props.min):undefined} max={props.max?String(props.max):undefined} onSelect={select}/></Suspense><div className="fm-footer"><button type="button" disabled={!todayAllowed} onClick={()=>select(today)}>Today</button>{!props.required && <button type="button" onClick={()=>select('')}>Clear date</button>}<button type="button" onClick={()=>setOpen(false)}>Cancel</button></div></FinancialModal>}
  </span>
})
