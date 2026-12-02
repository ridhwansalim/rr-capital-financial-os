import {Component, createRef, useLayoutEffect, useRef, useState, type ReactNode} from 'react'
import {MOTION_EASING, prefersReducedMotion, HEADING_REVEAL_DURATION} from '../../lib/motion'
import {ModalMotionEnabledContext} from './modalMotionContext'
import './financial-modal.css'

const duration=360
type Box={x:number;y:number;width:number;height:number}
type Snapshot={dialog:HTMLElement;body:HTMLElement|null;height:number;scroll:number;boxes:Map<HTMLElement,Box>;focus:HTMLElement|null}
type Props={selectionKey?:string;children:ReactNode}

/** Explicit selection commits only: never observes typing or replaces React-owned controls. */
export default class ModalSelectionMotion extends Component<Props,object,Snapshot|null>{
  private root=createRef<HTMLDivElement>()
  private animations=new Set<Animation>()
  private frame=0
  private media:MediaQueryList|null=null
  private stop=()=>{cancelAnimationFrame(this.frame);this.animations.forEach(animation=>animation.cancel());this.animations.clear()}
  componentDidMount(){this.media=matchMedia('(prefers-reduced-motion: reduce)');this.media.addEventListener('change',this.onMotionChange)}
  private onMotionChange=()=>{if(this.media?.matches)this.stop()}
  componentWillUnmount(){this.stop();this.media?.removeEventListener('change',this.onMotionChange)}
  private measure(dialog:HTMLElement){
    const origin=dialog.getBoundingClientRect(),boxes=new Map<HTMLElement,Box>()
    this.root.current?.querySelectorAll<HTMLElement>('[data-fm-motion]').forEach(element=>{
      if(element.closest('[role="dialog"]')!==dialog || !element.getClientRects().length || element.closest('[hidden], [inert]'))return
      const rect=element.getBoundingClientRect()
      boxes.set(element,{x:rect.left-origin.left,y:rect.top-origin.top,width:rect.width,height:rect.height})
    })
    return boxes
  }
  getSnapshotBeforeUpdate(previous:Props):Snapshot|null{
    if(this.props.selectionKey===undefined || previous.selectionKey===undefined || previous.selectionKey===this.props.selectionKey)return null
    const dialog=this.root.current?.closest<HTMLElement>('[role="dialog"]')
    if(!dialog)return null
    const body=this.root.current?.querySelector<HTMLElement>('.fm-body, .account-create-body') || null
    return {dialog,body,height:dialog.getBoundingClientRect().height,scroll:body?.scrollTop || 0,boxes:this.measure(dialog),focus:document.activeElement as HTMLElement|null}
  }
  componentDidUpdate(_previous:Props,_state:object,snapshot:Snapshot|null){
    if(!snapshot)return
    const {dialog,body,scroll,boxes,focus}=snapshot
    this.stop()
    if(focus && (!focus.isConnected || focus.closest('[inert]') || focus.matches(':disabled'))){
      const trigger=dialog.querySelector<HTMLElement>('.liquid-switcher .is-active') || dialog.querySelector<HTMLElement>('.fm-body input:not(:disabled), .fm-body select:not(:disabled), summary, button:not(:disabled)')
      trigger?.focus({preventScroll:true})
    }
    if(prefersReducedMotion() || typeof dialog.animate!=='function')return
    // Native scrolling/validation remains authoritative; only restore a still valid offset.
    if(body?.isConnected)body.scrollTop=Math.min(scroll,Math.max(0,body.scrollHeight-body.clientHeight))
    const height=dialog.getBoundingClientRect().height
    const play=(element:HTMLElement,frames:Keyframe[])=>{
      const animation=element.animate(frames,{duration,easing:MOTION_EASING})
      this.animations.add(animation)
      void animation.finished.catch(()=>{}).finally(()=>this.animations.delete(animation))
    }
    // A section's animated height already drives the shell; a second height
    // animation would temporarily constrain it and introduce scroll/reflow flicks.
    if(Math.abs(height-snapshot.height)>1 && !this.root.current?.querySelector('[data-fm-presence="moving"][aria-hidden="false"]'))play(dialog,[{height:`${snapshot.height}px`},{height:`${height}px`}])
    const next=this.measure(dialog)
    next.forEach((box,element)=>{
      // A collapsing/entering section owns its own opacity and geometry.
      if(element.closest('[data-fm-presence="moving"]'))return
      const before=boxes.get(element)
      if(!before)return
      const dx=before.x-box.x,dy=before.y-box.y
      if(Math.abs(dx)<.5 && Math.abs(dy)<.5)return
      play(element,[{translate:`${dx}px ${dy}px`},{translate:'0 0'}])
    })
    // Reposition open top-layer menus while a modal's content moves.
    const reposition=()=>{if(!this.animations.size)return;dialog.dispatchEvent(new Event('scroll',{bubbles:false}));this.frame=requestAnimationFrame(reposition)}
    if(this.animations.size)this.frame=requestAnimationFrame(reposition)
  }
  render(){return <ModalMotionEnabledContext.Provider value={this.props.selectionKey}><div ref={this.root} className="fm-motion-boundary" data-fm-motion-enabled={this.props.selectionKey!==undefined || undefined}>{this.props.children}</div></ModalMotionEnabledContext.Provider>}
}

/** Exiting controls immediately leave focus/validation, while their space eases closed. */
export function ModalPresence({show,children,className='',axis='height',enterDelay=0,onExitComplete,flowExit=false,animate=true}:{show:boolean;children:ReactNode;className?:string;axis?:'height'|'opacity';enterDelay?:number;onExitComplete?:()=>void;flowExit?:boolean;animate?:boolean}){
  const [present,setPresent]=useState(show)
  const [ready,setReady]=useState(show)
  const readyTimer=useRef<ReturnType<typeof setTimeout>|null>(null)
  const root=useRef<HTMLDivElement>(null),animation=useRef<Animation|null>(null),started=useRef(false)
  const latestShow=useRef(show)
  const exited=useRef(onExitComplete)
  exited.current=onExitComplete
  const lastVisibleChildren=useRef(children)
  if(show)lastVisibleChildren.current=children
  latestShow.current=show
  useLayoutEffect(()=>{
    const element=root.current
    if(readyTimer.current!==null){clearTimeout(readyTimer.current);readyTimer.current=null}
    if(!element){started.current=true;if(!show)exited.current?.();return}
    const rect=element.getBoundingClientRect()
    const previousHeight=element.getBoundingClientRect().height,previousOpacity=getComputedStyle(element).opacity,computedClip=getComputedStyle(element).clipPath
    const previousMarginTop=getComputedStyle(element).marginTop,previousMarginBottom=getComputedStyle(element).marginBottom
    const previousClip=computedClip==='none'?'inset(0 0 0 0)':computedClip
    animation.current?.cancel()
    animation.current=null
    element.dataset.fmPresence='idle'
    if(!started.current){started.current=true;if(show)return}
    if(!animate || prefersReducedMotion() || typeof element.animate!=='function'){setReady(show);setPresent(show);if(!show)exited.current?.();return}
    if(show)setPresent(true)
    setReady(show && enterDelay===0)
    if(show && enterDelay>0)readyTimer.current=setTimeout(()=>{readyTimer.current=null;setReady(true)},enterDelay)
    element.dataset.fmPresence='moving'
    if(show){
      element.style.position='';element.style.left='';element.style.top='';element.style.width='';element.style.height='';element.style.opacity='';element.style.zIndex=''
    }else if(!flowExit){
      // The real, inert section leaves flow while the boundary eases the remaining
      // layout, including parent gaps. Final removal then changes no geometry.
      const parent=element.parentElement!,bounds=parent.getBoundingClientRect()
      Object.assign(element.style,{position:'absolute',left:`${rect.left-bounds.left-parent.clientLeft+parent.scrollLeft}px`,top:`${rect.top-bounds.top-parent.clientTop+parent.scrollTop}px`,width:`${rect.width}px`,height:`${previousHeight}px`,zIndex:'1'})
    }
    const height=element.scrollHeight
    const frames:Keyframe[]=show
      ? [{opacity:present?previousOpacity:0,clipPath:present?previousClip:'inset(0 100% 0 0)',...(axis==='height'?{height:`${present?previousHeight:0}px`}:{})},{opacity:1,clipPath:'inset(0 0% 0 0)',...(axis==='height'?{height:`${height}px`}:{})}]
      : [{opacity:previousOpacity,clipPath:previousClip,...(flowExit?{height:`${previousHeight}px`,marginTop:previousMarginTop,marginBottom:previousMarginBottom}:{})},{opacity:0,clipPath:'inset(0 0 0 100%)',...(flowExit?{height:'0px',marginTop:'0px',marginBottom:'0px'}:{})}]
    const current=element.animate(frames,{duration:show?HEADING_REVEAL_DURATION:200,delay:show?enterDelay:0,easing:MOTION_EASING,fill:show?'backwards':'forwards'})
    animation.current=current
    void current.finished.then(()=>{if(animation.current!==current)return;element.dataset.fmPresence='idle';if(!show)element.style.opacity='0';animation.current=null;setPresent(show);if(!show)exited.current?.()}).catch(()=>{})
  },[show])
  useLayoutEffect(()=>{
    const media=matchMedia('(prefers-reduced-motion: reduce)')
    const reduce=()=>{if(media.matches){if(readyTimer.current!==null)clearTimeout(readyTimer.current);animation.current?.cancel();animation.current=null;if(root.current)root.current.dataset.fmPresence='idle';setReady(latestShow.current);setPresent(latestShow.current);if(!latestShow.current)exited.current?.()}}
    media.addEventListener('change',reduce)
    return()=>{media.removeEventListener('change',reduce);if(readyTimer.current!==null)clearTimeout(readyTimer.current);animation.current?.cancel()}
  },[])
  if(!show && !present)return null
  return <div ref={root} className={`fm-motion-presence ${className}`} data-fm-presence="idle" aria-hidden={!show || !ready} inert={!show || !ready}>
    <fieldset className="fm-presence-fields" disabled={!show || !ready}>{show?children:lastVisibleChildren.current}</fieldset>
  </div>
}
