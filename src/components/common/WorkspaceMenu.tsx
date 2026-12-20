import {useId,useRef,useState,type ReactNode} from 'react';
import Popover from './Popover';

/** Viewport-bound secondary actions; never clipped by a scrolling toolbar. */
export default function WorkspaceMenu({label,children,compact=false}:{label:string;children:ReactNode;compact?:boolean}){
  const [open,setOpen]=useState(false),anchor=useRef<HTMLButtonElement>(null),panel=useRef<HTMLDivElement>(null),id=useId();
  function close(){setOpen(false);anchor.current?.focus();}
  return <><button ref={anchor} className='button az-tools-trigger' type='button' aria-label={label} title={label} aria-expanded={open} aria-controls={open?id:undefined} onClick={()=>setOpen(!open)} onKeyDown={e=>{if(e.key==='ArrowDown'){e.preventDefault();setOpen(true);requestAnimationFrame(()=>panel.current?.querySelector<HTMLElement>('button,a,input,select')?.focus());}}}>{compact?'•••':label}<span aria-hidden='true'>{compact?'':' ▾'}</span></button>
    <Popover keepMounted open={open} anchor={anchor} onClose={()=>setOpen(false)} clampHeight className='az-tools-popover' style={{zIndex:'var(--z-dropdown, 1000)',width:'min(400px, calc(100vw - 24px))'}}><div id={id} ref={panel} onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();close();}}} role='group' aria-label={label}>{children}</div></Popover></>;
}
