// Shows a picture or PDF figure beside its row in the file list.
import {useEffect,useRef,useState,type PointerEvent} from 'react';
import {fileStoreService} from '../../services/FileStoreService';
import type {FileNode} from '../../types/files';
import Popover from '../common/Popover';
import {canPreview,drawPreview} from './imageHover';

export function useFilePreview(node:FileNode,blocked:boolean) {
  const row=useRef<HTMLDivElement|null>(null),run=useRef(0),timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  const [preview,setPreview]=useState<{dom:HTMLElement;destroy():void}>();
  const hide=()=>{run.current++;clearTimeout(timer.current);setPreview(undefined);};
  useEffect(()=>()=>{run.current++;clearTimeout(timer.current);},[]);
  useEffect(()=>()=>preview?.destroy(),[preview]);
  useEffect(()=>{if(blocked)hide();},[blocked]);
  // The list moving under a still pointer would leave the preview on the wrong row.
  useEffect(()=>{if(!preview)return;window.addEventListener('scroll',hide,true);return()=>window.removeEventListener('scroll',hide,true);},[preview]);
  function show(event:PointerEvent) {
    if(event.pointerType!=='mouse'||blocked||node.type!=='file'||!canPreview(node.name))return;
    const mine=++run.current;clearTimeout(timer.current);
    timer.current=setTimeout(()=>{void (async()=>{
      const drawn=await drawPreview(await fileStoreService.getFile(node.id)??undefined,node.name).catch(()=>undefined);
      if(mine===run.current&&drawn)setPreview(drawn);else drawn?.destroy();
    })();},250);
  }
  return {
    row,hide,
    events:{onPointerEnter:show,onPointerLeave:hide,onPointerDown:hide},
    element:preview&&<Popover open anchor={row} axis='inline' side='end' align='start' spacing={10} className='az-file-preview' style={{pointerEvents:'none',zIndex:'var(--z-dropdown, 1000)'}}><div ref={element=>{if(element&&preview.dom.parentElement!==element)element.replaceChildren(preview.dom);}}/></Popover>,
  };
}
