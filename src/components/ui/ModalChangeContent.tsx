import {useLayoutEffect,useRef,useState,type ReactNode} from 'react'
import {headingRevealFrames,HEADING_REVEAL_DURATION,MOTION_EASING,prefersReducedMotion} from '../../lib/motion'

/** One live content region. Retain outgoing React children, never duplicate DOM. */
export default function ModalChangeContent({selectionKey,children,className=''}:{selectionKey:string;children:ReactNode;className?:string}){
  const [shown,setShown]=useState({key:selectionKey,children}),[departing,setDeparting]=useState(false)
  const root=useRef<HTMLDivElement>(null),animation=useRef<Animation|null>(null),phase=useRef<'idle'|'out'|'swap'|'in'>('idle')
  const latest=useRef({key:selectionKey,children});latest.current={key:selectionKey,children}
  const lastVisible=useRef(children)
  const restoreFocus=useRef<{id:string;label:string|null;fallback:HTMLElement|null}|null>(null)
  const outgoingHeight=useRef<number|null>(null)
  if(shown.key===selectionKey && !departing)lastVisible.current=children
  const cancel=()=>{animation.current?.cancel();animation.current=null}
  useLayoutEffect(()=>{
    const element=root.current!
    if(shown.key!==selectionKey){
      const focused=document.activeElement as HTMLElement|null
      if(focused && element.contains(focused)){
        const fallback=element.closest('[role="dialog"]')?.querySelector<HTMLElement>('header button,summary,.liquid-switcher .is-active') || null
        restoreFocus.current={id:focused.id,label:focused.getAttribute('aria-label'),fallback}
        fallback?.focus({preventScroll:true})
      }
    }else{
      const previousFocus=restoreFocus.current
      if(previousFocus && (document.activeElement===previousFocus.fallback || document.activeElement===document.body)){
        const fields=Array.from(element.querySelectorAll<HTMLElement>('input:not(:disabled):not([type="hidden"]),select:not(:disabled),textarea:not(:disabled)')).filter(item=>!item.closest('[hidden],[inert]'))
        const controls=fields.length?fields:Array.from(element.querySelectorAll<HTMLElement>('button:not(:disabled),[tabindex="0"]')).filter(item=>!item.closest('[hidden],[inert]'))
        const target=controls.find(item=>previousFocus.id&&item.id===previousFocus.id) || controls.find(item=>previousFocus.label&&item.getAttribute('aria-label')===previousFocus.label) || controls[0]
        target?.focus({preventScroll:true})
      }
      restoreFocus.current=null
    }
    if(prefersReducedMotion() || typeof element.animate!=='function'){cancel();phase.current='idle';setDeparting(false);if(shown.key!==selectionKey)setShown(latest.current);return}
    if(shown.key===selectionKey){
      if(phase.current!=='swap' && phase.current!=='out')return
      cancel();phase.current='in';setDeparting(false)
      const height=element.getBoundingClientRect().height,frames=headingRevealFrames()
      if(outgoingHeight.current!==null && Math.abs(height-outgoingHeight.current)>1){frames[0].height=`${outgoingHeight.current}px`;frames[1].height=`${height}px`}
      outgoingHeight.current=null
      const current=element.animate(frames,{duration:HEADING_REVEAL_DURATION,easing:MOTION_EASING});animation.current=current
      void current.finished.then(()=>{if(animation.current===current){animation.current=null;phase.current='idle'}}).catch(()=>{});return
    }
    const css=getComputedStyle(element),from={opacity:css.opacity,clipPath:css.clipPath==='none'?'inset(0 0 0 0)':css.clipPath}
    outgoingHeight.current=element.getBoundingClientRect().height
    cancel();phase.current='out'
    setDeparting(true)
    const current=element.animate([from,{opacity:0,clipPath:'inset(0 0 0 100%)'}],{duration:200,easing:MOTION_EASING,fill:'forwards'});animation.current=current
    void current.finished.then(()=>{if(animation.current!==current)return;phase.current='swap';setShown(latest.current);setDeparting(false)}).catch(()=>{})
  },[selectionKey,shown.key])
  useLayoutEffect(()=>{
    const media=matchMedia('(prefers-reduced-motion: reduce)'),reduce=()=>{if(media.matches){cancel();phase.current='idle';setDeparting(false);setShown(latest.current)}}
    media.addEventListener('change',reduce);return()=>{media.removeEventListener('change',reduce);cancel()}
  },[])
  return <div ref={root} className={className} aria-hidden={departing} inert={departing}>{shown.key===selectionKey&&!departing?children:lastVisible.current}</div>
}
