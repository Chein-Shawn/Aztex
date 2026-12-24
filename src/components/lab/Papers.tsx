import {useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import type {PaperScene} from './paperScene';

export interface PaperItem {id:string|number;title:string;detail?:string;image:string;/** Address of the LaTeX shown under the lifted corner. */source?:string;label:string;actions?:ReactNode;}
// A page that moves is an extra: skip it for people who asked for less motion or less data.
const plain=()=>typeof matchMedia!=='function'||matchMedia('(prefers-reduced-motion: reduce)').matches||Boolean((navigator as {connection?:{saveData?:boolean}}).connection?.saveData);

/** Report pages in a row. With `moving` they lie on the desk in three dimensions. */
export default function Papers({items,busy,moving=false,hint=false,oneClick=false,onOpen}:{items:PaperItem[];busy:boolean;moving?:boolean;/** Show once that a corner lifts. */hint?:boolean;oneClick?:boolean;onOpen(index:number):void}) {
  const [lifted,setLifted]=useState(-1),[live,setLive]=useState(false);
  const canvas=useRef<HTMLCanvasElement>(null),slots=useRef<(HTMLElement|null)[]>([]),scene=useRef<PaperScene|undefined>(undefined);
  const shown=useMemo(()=>items.length?JSON.stringify(items.map(item=>[item.image,item.source])):'',[items]);
  useEffect(()=>{
    const target=canvas.current;if(!moving||!target||!shown||plain())return;
    let closed=false;const lost=()=>{setLive(false);scene.current?.dispose();scene.current=undefined;};
    const sheets=(JSON.parse(shown) as [string,string|undefined][]).map(([page,source],index)=>({slot:slots.current[index]!,page,source:source||undefined}));
    const start=()=>void import('./paperScene').then(({mountPapers})=>closed?undefined:mountPapers(target,sheets,()=>{if(!closed)setLive(true);},hint))
      .then(ready=>{if(closed)ready?.dispose();else scene.current=ready;}).catch(()=>{if(!closed)setLive(false);});
    const timer=setTimeout(start,250);target.addEventListener('papers-lost',lost);
    return()=>{closed=true;clearTimeout(timer);target.removeEventListener('papers-lost',lost);scene.current?.dispose();scene.current=undefined;setLive(false);};
  },[shown,moving,hint]);
  const lift=(index:number,on:boolean)=>{setLifted(old=>on?index:old===index?-1:old);scene.current?.lift(index,on);};
  const open=(index:number)=>{if(busy)return;scene.current?.pick(index);onOpen(index);};
  return <div className={`az-papers ${live?'is-live':''}`}>
    {/* A canvas whose drawing was thrown away cannot be used again. */}{moving&&<canvas key={shown} ref={canvas} aria-hidden='true'/>}
    {items.map((item,index)=><div className={`az-paper ${lifted===index?'is-lifted':''}`} key={item.id} onPointerEnter={()=>lift(index,true)} onPointerLeave={()=>lift(index,false)}>
      <button type='button' className='az-template' aria-label={item.label} title={item.label} disabled={busy} onClick={oneClick?()=>open(index):undefined} onDoubleClick={oneClick?undefined:()=>open(index)} onKeyDown={event=>{if(!oneClick&&event.key==='Enter'){event.preventDefault();open(index);}}} onFocus={()=>lift(index,true)} onBlur={()=>lift(index,false)}>
        <span className='az-sheet' ref={node=>{slots.current[index]=node;}}><img src={item.image} alt='' draggable={false}/></span>
      </button>
      <h2>{item.title}</h2>{item.detail&&<p>{item.detail}</p>}
      {item.actions&&<div className='az-paper-actions'>{item.actions}</div>}
    </div>)}
  </div>;
}
