import {useLayoutEffect, useRef, useState} from 'react'
import {headingRevealFrames, HEADING_REVEAL_DURATION, MOTION_EASING, prefersReducedMotion} from '../../lib/motion'

/** One visible text node: exit the old words, then use the Dashboard heading reveal. */
export default function ModalChangeText({text,selectionKey}:{text:string;selectionKey?:string}){
  const [shown,setShown]=useState(text)
  const visual=useRef<HTMLSpanElement>(null),animation=useRef<Animation|null>(null)
  const latest=useRef(text),phase=useRef<'idle'|'out'|'swap'|'in'>('idle')
  const previous=useRef({text,selectionKey})
  latest.current=text
  const stop=()=>{animation.current?.cancel();animation.current=null}
  useLayoutEffect(()=>{
    const element=visual.current!
    const old=previous.current
    previous.current={text,selectionKey}
    const silent=selectionKey!==undefined && selectionKey===old.selectionKey && text!==old.text
    if(prefersReducedMotion() || typeof element.animate!=='function' || silent){stop();phase.current='idle';setShown(text);return}
    const enter=(from?:Keyframe)=>{
      stop();phase.current='in'
      const frames=headingRevealFrames()
      if(from)frames[0]=from
      const current=element.animate(frames,{duration:HEADING_REVEAL_DURATION,easing:MOTION_EASING})
      animation.current=current
      void current.finished.then(()=>{if(animation.current!==current)return;animation.current=null;phase.current='idle'}).catch(()=>{})
    }
    if(phase.current==='swap'){
      if(shown!==text){setShown(text);return}
      enter();return
    }
    if(text===shown){
      if(phase.current==='out'){const css=getComputedStyle(element);enter({opacity:css.opacity,clipPath:css.clipPath})}
      return
    }
    const css=getComputedStyle(element),from={opacity:css.opacity,clipPath:css.clipPath==='none'?'inset(0 0 0 0)':css.clipPath}
    stop();phase.current='out'
    const current=element.animate([from,{opacity:0,clipPath:'inset(0 0 0 100%)'}],{duration:200,easing:MOTION_EASING,fill:'forwards'})
    animation.current=current
    void current.finished.then(()=>{if(animation.current!==current)return;phase.current='swap';setShown(latest.current)}).catch(()=>{})
  },[text,shown,selectionKey])
  useLayoutEffect(()=>{
    const media=matchMedia('(prefers-reduced-motion: reduce)')
    const reduce=()=>{if(media.matches){stop();phase.current='idle';setShown(latest.current)}}
    media.addEventListener('change',reduce)
    return()=>{media.removeEventListener('change',reduce);stop()}
  },[])
  return <span className="fm-change-text"><span className="sr-only">{text}</span><span ref={visual} className="fm-change-text-visible" aria-hidden="true">{shown}</span></span>
}
