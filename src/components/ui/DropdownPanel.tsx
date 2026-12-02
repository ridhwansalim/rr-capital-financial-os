import {useLayoutEffect, useRef, type HTMLAttributes, type Ref, type RefObject} from 'react'
import '../../styles/dropdowns.css'

/** Top-layer painting avoids clipping inside scrolling forms without leaving their focus trap. */
export default function DropdownPanel({anchor,onClose,children,className='',panelRef,...props}:HTMLAttributes<HTMLDivElement> & {anchor:RefObject<HTMLElement|null>;onClose:()=>void;panelRef?:Ref<HTMLDivElement>}) {
  const panel=useRef<HTMLDivElement>(null), close=useRef(onClose)
  close.current=onClose
  useLayoutEffect(()=>{
    const element=panel.current!, trigger=anchor.current
    if(!trigger)return
    let frame=0
    const position=()=>{
      frame=0
      if(!trigger.isConnected){close.current();return}
      const rect=trigger.getBoundingClientRect(), viewport=window.visualViewport
      const left=viewport?.offsetLeft || 0, top=viewport?.offsetTop || 0, width=viewport?.width || innerWidth, height=viewport?.height || innerHeight
      let bottom=top+height-12, ceiling=top+12
      const overlay=trigger.closest<HTMLElement>('.financial-modal-overlay')
      if(overlay){const bounds=overlay.getBoundingClientRect(),css=getComputedStyle(overlay);bottom=Math.min(bottom,bounds.bottom-parseFloat(css.paddingBottom)-6);ceiling=Math.max(ceiling,bounds.top+parseFloat(css.paddingTop)+6)}
      const dock=document.querySelector<HTMLElement>('.app-mobile-nav')?.getBoundingClientRect()
      if(dock && dock.height>0 && dock.top>top)bottom=Math.min(bottom,dock.top-8)
      const below=bottom-rect.bottom-6, above=rect.top-ceiling-6
      const down=below>=Math.min(200,height*.4) || below>=above
      const available=Math.max(0,down?below:above), menuWidth=Math.min(Math.max(rect.width,160),width-24)
      const menuHeight=Math.min(192,height*.3,available)
      if(rect.bottom<top || rect.top>top+height || available<36){close.current();return}
      element.style.width=`${menuWidth}px`
      element.style.maxHeight=`${menuHeight}px`
      element.style.left=`${Math.max(left+12,Math.min(rect.left,left+width-menuWidth-12))}px`
      element.style.top=`${down?rect.bottom+6:Math.max(ceiling,rect.top-6-Math.min(element.scrollHeight,menuHeight))}px`
      element.dataset.side=down?'bottom':'top'
    }
    const schedule=(event?:Event)=>{if(event?.target instanceof Node && element.contains(event.target))return;if(!frame)frame=requestAnimationFrame(position)}
    const outside=(event:PointerEvent)=>{const target=event.target as Node;if(!element.contains(target) && !trigger.contains(target))close.current()}
    const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close.current();trigger.focus({preventScroll:true})}}
    const another=(event:Event)=>{if((event as CustomEvent).detail!==element)close.current()}
    window.dispatchEvent(new CustomEvent('rr:dropdown-opened',{detail:element}))
    position()
    if(typeof element.showPopover==='function')element.showPopover()
    position()
    document.addEventListener('pointerdown',outside,true)
    document.addEventListener('keydown',escape,true)
    document.addEventListener('scroll',schedule,true)
    window.addEventListener('resize',schedule)
    window.visualViewport?.addEventListener('resize',schedule)
    window.visualViewport?.addEventListener('scroll',schedule)
    window.addEventListener('rr:dropdown-opened',another)
    return()=>{
      cancelAnimationFrame(frame)
      if(typeof element.hidePopover==='function' && element.matches(':popover-open'))element.hidePopover()
      document.removeEventListener('pointerdown',outside,true);document.removeEventListener('keydown',escape,true);document.removeEventListener('scroll',schedule,true)
      window.removeEventListener('resize',schedule);window.visualViewport?.removeEventListener('resize',schedule);window.visualViewport?.removeEventListener('scroll',schedule);window.removeEventListener('rr:dropdown-opened',another)
    }
  },[anchor])
  return <div {...props} ref={element=>{panel.current=element;if(typeof panelRef==='function')panelRef(element);else if(panelRef)panelRef.current=element}} popover="manual" className={`rr-dropdown-panel ${className}`}>{children}</div>
}
