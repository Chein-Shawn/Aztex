import {useEffect,useLayoutEffect,useRef,useState,type RefObject} from 'react';
import {createPortal} from 'react-dom';
import type {EditorView} from '@codemirror/view';
import {useTranslation} from 'react-i18next';
import {cloudRuntime} from '../lab/cloudRuntime';
import {bibEntryAt,type BibEntry} from './bibEntry';
import {processTextSelection} from '../../utils/fileCommentUtils';

export default function EditorContextMenu({container,viewRef,readOnly=false,projectId,path,comments=true}:{container:RefObject<HTMLDivElement|null>;viewRef:RefObject<EditorView|null>;readOnly?:boolean;projectId:string;path?:string;comments?:boolean}){
  const {t}=useTranslation(),[position,setPosition]=useState<{x:number;y:number}>(),[error,setError]=useState('');
  const menu=useRef<HTMLDivElement>(null),snapshot=useRef<{doc:EditorView['state']['doc'];from:number;to:number;entry?:BibEntry}|undefined>(undefined);
  const close=()=>{setPosition(undefined);viewRef.current?.focus();};
  useEffect(()=>{
    const element=container.current;if(!element)return;
    const open=(event:MouseEvent|KeyboardEvent)=>{
      if(event instanceof KeyboardEvent&&event.key!=='ContextMenu'&&!(event.shiftKey&&event.key==='F10'))return;
      const view=viewRef.current;if(!view||!(event.target instanceof Node)||!view.dom.contains(event.target))return;
      event.preventDefault();event.stopPropagation();const range=view.state.selection.main;
      // In a bibliography the menu acts on the entry under the pointer.
      const at=event instanceof MouseEvent?view.posAtCoords({x:event.clientX,y:event.clientY})??range.head:range.head;
      const entry=/\.bib$/i.test(path||'')?bibEntryAt(view.state.doc.toString(),at):undefined;
      snapshot.current={doc:view.state.doc,from:range.from,to:range.to,entry};setError('');
      const coords=event instanceof MouseEvent?{x:event.clientX,y:event.clientY}:view.coordsAtPos(range.head);
      setPosition({x:coords&&'x'in coords?coords.x:coords?.left||16,y:coords&&'y'in coords?coords.y:coords?.bottom||16});
    };
    element.addEventListener('contextmenu',open);element.addEventListener('keydown',open);
    return()=>{element.removeEventListener('contextmenu',open);element.removeEventListener('keydown',open);};
  },[container,viewRef,path]);
  useLayoutEffect(()=>{if(!position||!menu.current)return;const element=menu.current,rect=element.getBoundingClientRect();element.style.left=`${Math.max(8,Math.min(position.x,innerWidth-rect.width-8))}px`;element.style.top=`${Math.max(8,Math.min(position.y,innerHeight-rect.height-8))}px`;element.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();},[position]);
  useEffect(()=>{if(!position)return;const outside=(event:Event)=>{if(!menu.current?.contains(event.target as Node))setPosition(undefined);};window.addEventListener('mousedown',outside);window.addEventListener('resize',outside);document.addEventListener('scroll',outside,true);return()=>{window.removeEventListener('mousedown',outside);window.removeEventListener('resize',outside);document.removeEventListener('scroll',outside,true);};},[position]);
  if(!position||!snapshot.current)return null;
  const selected=snapshot.current.from!==snapshot.current.to,writable=!readOnly&&!viewRef.current?.state.readOnly,canAI=Boolean(path);
  const fresh=()=>{const view=viewRef.current;if(!view||view.state.doc!==snapshot.current?.doc)throw new Error('The text changed while the menu was open. Select it again.');return view;};
  async function clipboard(action:'copy'|'cut'|'paste'){
    try{const view=fresh(),range=snapshot.current!;
      if(action==='paste'){const text=await navigator.clipboard.readText();fresh();view.dispatch({changes:{from:range.from,to:range.to,insert:text},selection:{anchor:range.from+text.length},userEvent:'input.paste'});}
      else {await navigator.clipboard.writeText(processTextSelection(range.doc.sliceString(range.from,range.to)));if(action==='cut'){fresh();view.dispatch({changes:{from:range.from,to:range.to},selection:{anchor:range.from},userEvent:'delete.cut'});}}
      close();
    }catch(error){setError(error instanceof Error&&error.message.includes('text changed')?error.message:'Clipboard permission was denied. Use the keyboard shortcut or your browser’s Paste action.');}
  }
  const entry=snapshot.current.entry,target=selected?snapshot.current:entry;
  async function copyText(text:string){try{await navigator.clipboard.writeText(text);close();}catch{setError('Clipboard permission was denied. Use the keyboard shortcut or your browser’s Paste action.');}}
  const requestAI=()=>{try{const view=fresh(),range=target!;document.dispatchEvent(new CustomEvent('aztex-ai-selection',{detail:{projectId,path,base:view.state.doc.toString(),from:range.from,to:range.to,text:view.state.sliceDoc(range.from,range.to)}}));close();}catch(e){setError((e as Error).message);}};
  return createPortal(<div ref={menu} role='menu' aria-label={t('Editor actions')} className='az-editor-context-menu' style={{position:'fixed',left:position.x,top:position.y}} onKeyDown={event=>{if(event.key==='Escape'||event.key==='Tab'){event.preventDefault();close();}else if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){event.preventDefault();const items=[...menu.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')],index=items.indexOf(document.activeElement as HTMLButtonElement);items[event.key==='Home'?0:event.key==='End'?items.length-1:(index+(event.key==='ArrowDown'?1:-1)+items.length)%items.length]?.focus();}}}>
    {entry&&<><button role='menuitem' onClick={()=>void copyText(`\\cite{${entry.key}}`)}>{t('Copy citation')}<kbd>{`\\cite{${entry.key}}`}</kbd></button>
    <button role='menuitem' onClick={()=>void copyText(snapshot.current!.doc.sliceString(entry.from,entry.to))}>{t('Copy this entry')}</button></>}
    {comments&&<button role='menuitem' disabled={!selected||!writable} onClick={()=>{try{fresh();document.dispatchEvent(new CustomEvent('show-comment-modal',{detail:{selection:{from:snapshot.current!.from,to:snapshot.current!.to}}}));setPosition(undefined);}catch(e){setError((e as Error).message);}}}>{t('Add Comment')}</button>}
    <button role='menuitem' disabled={!target||!writable||!canAI} title={t(!target?'Select text first.':'Review AI edits before applying them.')} onClick={()=>requestAI()}>{t(!selected&&entry?'Edit this entry with AI':'Edit selection with AI')}</button>
    <hr/><button role='menuitem' disabled={!selected} onClick={()=>void clipboard('copy')}>{t('Copy')}<kbd>⌘/Ctrl C</kbd></button>
    <button role='menuitem' disabled={!selected||!writable} onClick={()=>void clipboard('cut')}>{t('Cut')}<kbd>⌘/Ctrl X</kbd></button>
    <button role='menuitem' disabled={!writable} onClick={()=>void clipboard('paste')}>{t('Paste')}<kbd>⌘/Ctrl V</kbd></button>
    <button role='menuitem' onClick={()=>{const view=viewRef.current;if(view)view.dispatch({selection:{anchor:0,head:view.state.doc.length}});close();}}>{t('Select all')}<kbd>⌘/Ctrl A</kbd></button>
    {!selected&&!entry&&<p>{t('Select text to comment or request AI edits.')}</p>}{error&&<p role='alert'>{t(error)}</p>}
  </div>,document.body);
}
