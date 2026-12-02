import {forwardRef, useContext, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type SelectHTMLAttributes} from 'react'
import {ChevronDown} from 'lucide-react'
import DropdownPanel from './DropdownPanel'
import ModalChangeText from './ModalChangeText'
import {ModalMotionEnabledContext} from './modalMotionContext'

type Choice={value:string;label:string;disabled:boolean;group:string;selected:boolean;index:number}
type Snapshot={options:Choice[];text:string;minHeight:string;paddingLeft:string;fontSize:string;fontWeight:string}

/** Retains a real form select and its handlers; only its visible menu is replaced. */
export default forwardRef<HTMLSelectElement,SelectHTMLAttributes<HTMLSelectElement>>(function AppSelect(props,forwardedRef){
  const {children,className='',style,onChange,onKeyDown,onPointerDown,onMouseDown,onClick,onBlur,...rest}=props
  const native=useRef<HTMLSelectElement>(null), root=useRef<HTMLSpanElement>(null), list=useRef<HTMLDivElement>(null)
  const [open,setOpen]=useState(false), [active,setActive]=useState(-1)
  const [snapshot,setSnapshot]=useState<Snapshot>({options:[],text:'',minHeight:'40px',paddingLeft:'12px',fontSize:'14px',fontWeight:'400'})
  const typed=useRef({text:'',at:0}), id=useId()
  const motionKey=useContext(ModalMotionEnabledContext)
  const [selectionEpoch,setSelectionEpoch]=useState(0)
  const read=()=>{
    const select=native.current;if(!select)return
    const options=Array.from(select.options).map((option,index)=>({value:option.value,label:option.label,disabled:option.disabled || (option.parentElement instanceof HTMLOptGroupElement && option.parentElement.disabled),group:option.parentElement instanceof HTMLOptGroupElement?option.parentElement.label:'',selected:option.selected,index}))
    const css=getComputedStyle(select)
    const next={options,text:options.filter(option=>option.selected).map(option=>option.label).join(', '),minHeight:`${Math.max(36,parseFloat(css.minHeight)||0)}px`,paddingLeft:css.paddingLeft,fontSize:css.fontSize,fontWeight:css.fontWeight}
    setSnapshot(previous=>JSON.stringify(previous)===JSON.stringify(next)?previous:next)
  }
  useLayoutEffect(read)
  useLayoutEffect(()=>{if(props.disabled || props.hidden)setOpen(false)},[props.disabled,props.hidden])
  const show=()=>{if(props.disabled || !snapshot.options.length)return;typed.current={text:'',at:0};setActive(snapshot.options.find(option=>option.selected && !option.disabled)?.index ?? snapshot.options.find(option=>!option.disabled)?.index ?? -1);setOpen(true)}
  const choose=(index:number)=>{
    const select=native.current,option=select?.options[index]
    if(!select || !option || snapshot.options[index]?.disabled || props.disabled)return
    if(props.multiple)option.selected=!option.selected;else select.selectedIndex=index
    select.dispatchEvent(new Event('input',{bubbles:true}));select.dispatchEvent(new Event('change',{bubbles:true}));read()
    if(!props.multiple)setOpen(false)
    select.focus({preventScroll:true})
  }
  useLayoutEffect(()=>{
    if(!open || !list.current)return
    const option=list.current.querySelector<HTMLElement>(`[data-option-index="${active}"]`)
    if(option){const rect=option.getBoundingClientRect(),bounds=list.current.getBoundingClientRect();if(rect.top<bounds.top || rect.bottom>bounds.bottom)list.current.scrollTop+=rect.top-bounds.top-(bounds.height-rect.height)/2}
  },[open,active])
  const keyDown=(event:KeyboardEvent<HTMLSelectElement>)=>{
    onKeyDown?.(event);if(event.defaultPrevented || props.disabled)return
    if(event.key==='Tab'){setOpen(false);return}
    const enabled=snapshot.options.filter(option=>!option.disabled)
    if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){
      event.preventDefault()
      const current=enabled.findIndex(option=>option.index===(open?active:snapshot.options.find(option=>option.selected)?.index))
      const index=event.key==='Home'?0:event.key==='End'?enabled.length-1:Math.max(0,Math.min(enabled.length-1,current+(event.key==='ArrowDown'?1:-1)))
      if(enabled[index]){setActive(enabled[index].index);setOpen(true)}
    }else if(event.key==='Enter' || event.key===' '){event.preventDefault();if(open)choose(active);else show()}
    else if(event.key==='Escape' && open){event.preventDefault();event.stopPropagation();setOpen(false)}
    else if(event.key.length===1 && !event.ctrlKey && !event.metaKey && !event.altKey){
      event.preventDefault();const now=Date.now();typed.current={text:now-typed.current.at>800?event.key:typed.current.text+event.key,at:now}
      const option=enabled.find(option=>option.label.toLocaleLowerCase().startsWith(typed.current.text.toLocaleLowerCase()))
      if(option){setActive(option.index);setOpen(true)}
    }
  }
  return <span ref={root} className={`rr-select ${className}`} style={style} hidden={props.hidden} data-disabled={props.disabled || undefined}>
    <span className="rr-select-display" aria-hidden="true" style={{minHeight:snapshot.minHeight,paddingLeft:snapshot.paddingLeft,fontSize:snapshot.fontSize,fontWeight:snapshot.fontWeight}}><span>{motionKey!==undefined?<ModalChangeText text={snapshot.text || '\u00a0'} selectionKey={`${motionKey}:${selectionEpoch}`}/>:snapshot.text || '\u00a0'}</span><ChevronDown size={16}/></span>
    <select {...rest} className={`rr-select-native ${className}`} style={style} ref={element=>{native.current=element;if(typeof forwardedRef==='function')forwardedRef(element);else if(forwardedRef)forwardedRef.current=element}} aria-expanded={open} aria-controls={open?id:undefined} aria-activedescendant={open && active>=0?`${id}-${active}`:undefined} onChange={event=>{onChange?.(event);setSelectionEpoch(value=>value+1);read()}} onBlur={event=>{onBlur?.(event);if(!root.current?.contains(event.relatedTarget as Node|null))setOpen(false)}} onKeyDown={keyDown} onPointerDown={event=>{onPointerDown?.(event);if(!event.defaultPrevented && !props.disabled){event.preventDefault();native.current?.focus({preventScroll:true});if(open)setOpen(false);else show()}}} onMouseDown={event=>{onMouseDown?.(event);event.preventDefault()}} onClick={event=>{onClick?.(event);event.preventDefault()}}>{children}</select>
    {open && <DropdownPanel anchor={native} panelRef={list} onClose={()=>setOpen(false)} id={id} role="listbox" aria-label={props['aria-label'] || 'Choices'} aria-multiselectable={props.multiple || undefined}>
      <div className="rr-dropdown-options">{snapshot.options.map((option,index)=><span key={`${option.index}:${option.value}`} className="rr-dropdown-entry">{option.group && snapshot.options[index-1]?.group!==option.group && <span className="rr-dropdown-group">{option.group}</span>}<button type="button" role="option" id={`${id}-${option.index}`} data-option-index={option.index} data-placeholder={option.value==='' || undefined} aria-selected={option.selected} data-active={active===option.index} tabIndex={-1} disabled={option.disabled} className="rr-dropdown-option" onMouseDown={event=>event.preventDefault()} onClick={event=>{event.preventDefault();event.stopPropagation();choose(option.index)}}>{option.label}</button></span>)}</div>
    </DropdownPanel>}
  </span>
})
