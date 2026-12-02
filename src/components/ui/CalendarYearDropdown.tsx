import {useEffect, useId, useRef, useState, type KeyboardEvent} from 'react'
import {ChevronDown} from 'lucide-react'
import ModalChangeText from './ModalChangeText'
import type {DropdownProps} from 'react-day-picker'

/** Shared month/year menu, with the same styling and scrollbar-free list. */
export default function CalendarYearDropdown({options=[], value, onChange, disabled, 'aria-label':label, kind='year'}:DropdownProps & {kind?:'year'|'month'}) {
  const [open,setOpen]=useState(false)
  const [active,setActive]=useState(Number(value))
  const root=useRef<HTMLSpanElement>(null), list=useRef<HTMLDivElement>(null), select=useRef<HTMLSelectElement>(null)
  const id=useId(), typed=useRef({text:'',at:0})
  const enabled=options.filter(option=>!option.disabled)
  const selected=options.find(option=>option.value===Number(value))
  const show=()=>{if(!disabled){typed.current={text:'',at:0};setActive(Number(value));setOpen(true)}}
  const choose=(optionValue:number)=>{
    if(disabled || !enabled.some(option=>option.value===optionValue))return
    if(select.current){select.current.value=String(optionValue);select.current.dispatchEvent(new Event('change',{bubbles:true}))}
    setOpen(false)
  }
  useEffect(()=>{
    if(!open)return
    const outside=(event:PointerEvent)=>{if(!root.current?.contains(event.target as Node))setOpen(false)}
    document.addEventListener('pointerdown',outside)
    return()=>document.removeEventListener('pointerdown',outside)
  },[open])
  useEffect(()=>{if(disabled)setOpen(false)},[disabled])
  useEffect(()=>{
    if(!open || !list.current)return
    const option=list.current.querySelector<HTMLElement>(`[data-calendar-value="${active}"]`)
    if(option){const box=option.getBoundingClientRect(),bounds=list.current.getBoundingClientRect();if(box.top<bounds.top || box.bottom>bounds.bottom)list.current.scrollTop+=box.top-bounds.top-(bounds.height-box.height)/2}
  },[open,active])
  const keyDown=(event:KeyboardEvent<HTMLButtonElement>)=>{
    if(event.key==='Escape' && open){event.preventDefault();event.stopPropagation();setOpen(false);return}
    if(event.key==='Tab'){setOpen(false);return}
    if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){
      event.preventDefault()
      const index=enabled.findIndex(option=>option.value===(open?active:Number(value)))
      const next=event.key==='Home'?0:event.key==='End'?enabled.length-1:Math.max(0,Math.min(enabled.length-1,index+(event.key==='ArrowDown'?1:-1)))
      if(enabled[next]){setActive(enabled[next].value);setOpen(true)}
    }else if(event.key==='Enter' || event.key===' '){event.preventDefault();if(open)choose(active);else show()}
    else if(!event.ctrlKey && !event.metaKey && !event.altKey && /^[a-z0-9]$/i.test(event.key)){
      event.preventDefault()
      const now=Date.now();typed.current={text:now-typed.current.at>800?event.key:typed.current.text+event.key,at:now}
      const option=enabled.find(option=>(kind==='month'?option.label:String(option.value)).toLocaleLowerCase().startsWith(typed.current.text.toLocaleLowerCase()))
      if(option){setActive(option.value);setOpen(true)}
    }
  }
  return <span ref={root} className={`app-calendar-dropdown app-calendar-${kind}-dropdown`} onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node|null))setOpen(false)}}>
    <select hidden aria-hidden="true" tabIndex={-1} ref={select} value={value} onChange={onChange} disabled={disabled}>{options.map(option=><option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>)}</select>
    <button type="button" className={`app-calendar-dropdown-trigger app-calendar-${kind}-trigger`} role="combobox" aria-label={label || `Choose ${kind}`} aria-haspopup="listbox" aria-expanded={open} aria-controls={open?id:undefined} aria-activedescendant={open?`${id}-${active}`:undefined} disabled={disabled} onClick={()=>open?setOpen(false):show()} onKeyDown={keyDown}><ModalChangeText text={String(selected?.label || value)}/><ChevronDown size={16} aria-hidden="true"/></button>
    {open && <div id={id} ref={list} className={`app-calendar-dropdown-list app-calendar-${kind}-list`} role="listbox" aria-label={kind==='month'?'Months':'Years'}>{options.map(option=><button type="button" role="option" tabIndex={-1} id={`${id}-${option.value}`} key={option.value} data-calendar-value={option.value} data-active={option.value===active} aria-selected={option.value===Number(value)} disabled={option.disabled} onMouseDown={event=>event.preventDefault()} onClick={()=>choose(option.value)}>{option.label}</button>)}</div>}
  </span>
}

export function CalendarMonthDropdown(props:DropdownProps) {
  return <CalendarYearDropdown {...props} kind="month"/>
}
