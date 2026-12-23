// What a view link opens: the PDF beside its source, with nothing that can change it.
import {useCallback,useEffect,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {EditorState} from '@codemirror/state';
import {EditorView,lineNumbers} from '@codemirror/view';
import {StreamLanguage,defaultHighlightStyle,syntaxHighlighting} from '@codemirror/language';
import {stex} from '@codemirror/legacy-modes/mode/stex';
import * as pdfjs from 'pdfjs-dist';
import {jumpTo} from '../../extensions/codemirror/JumpFlash';
import {parseSynctex} from '../../utils/latexSynctexParser';
import {sharedBytes,sharedReport,type SharedReport} from './shareLinks';
import '../../styles/share.css';
if(!pdfjs.GlobalWorkerOptions.workerSrc)pdfjs.GlobalWorkerOptions.workerSrc=new URL('pdfjs-dist/build/pdf.worker.min.mjs',import.meta.url).toString();
const isText=(path:string)=>/\.(tex|ltx|latex|bib|bst|sty|cls|txt|csv|md)$/i.test(path),isImage=(path:string)=>/\.(png|jpe?g|gif|webp|svg)$/i.test(path);
async function unpack(bytes:Uint8Array){return bytes[0]===0x1f&&bytes[1]===0x8b?new Uint8Array(await new Response(new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()):bytes;}
function Page({pdf,number,width,onPoint}:{pdf:pdfjs.PDFDocumentProxy;number:number;width:number;onPoint:(page:number,x:number,y:number)=>void}){
  const box=useRef<HTMLDivElement>(null),[ratio,setRatio]=useState(1.414),[near,setNear]=useState(number<3);const size=useRef(1);
  useEffect(()=>{const watch=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting))setNear(true);},{rootMargin:'800px'});watch.observe(box.current!);return()=>watch.disconnect();},[]);
  useEffect(()=>{
    if(!near||!width)return;let task:pdfjs.RenderTask|undefined,open=true;
    void pdf.getPage(number).then(page=>{
      if(!open)return;const natural=page.getViewport({scale:1}),scale=width/natural.width,sharp=Math.min(window.devicePixelRatio||1,2),viewport=page.getViewport({scale:scale*sharp}),canvas=document.createElement('canvas');
      size.current=scale;setRatio(natural.height/natural.width);canvas.width=viewport.width;canvas.height=viewport.height;
      task=page.render({canvas,viewport});return task.promise.then(()=>{if(open)box.current?.replaceChildren(canvas);});
    }).catch(()=>{});
    return()=>{open=false;task?.cancel();};
  },[pdf,number,width,near]);
  return <div ref={box} className='az-shared-page' style={{height:width*ratio}} onDoubleClick={event=>{const frame=event.currentTarget.getBoundingClientRect();onPoint(number,(event.clientX-frame.left)/size.current,(event.clientY-frame.top)/size.current);}}/>;
}
export default function SharedView({token}:{token:string}){
  const {t}=useTranslation();
  const [report,setReport]=useState<SharedReport>(),[error,setError]=useState(''),[path,setPath]=useState(''),[picture,setPicture]=useState(''),[pdf,setPdf]=useState<pdfjs.PDFDocumentProxy>(),[address,setAddress]=useState(''),[width,setWidth]=useState(0),[side,setSide]=useState<'pdf'|'source'>('pdf');
  const editor=useRef<EditorView>(undefined),host=useRef<HTMLDivElement>(null),pages=useRef<HTMLDivElement>(null),cache=useRef(new Map<string,Uint8Array>()),positions=useRef<ReturnType<typeof parseSynctex>>(undefined),wanted=useRef('');
  const show=useCallback(async(next:string,line?:number)=>{
    wanted.current=next;setPath(next);setPicture('');
    try{
      let bytes=cache.current.get(next);if(!bytes){bytes=await sharedBytes(token,next);cache.current.set(next,bytes);}
      if(wanted.current!==next)return;
      if(isImage(next)){const type=next.toLowerCase().endsWith('.svg')?'image/svg+xml':'image/*';setPicture(URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>],{type})));}
      const view=editor.current;if(!view)return;
      view.setState(EditorState.create({doc:isText(next)?new TextDecoder().decode(bytes):t(isImage(next)?'':'This file has no text to show.'),extensions:[lineNumbers(),EditorView.lineWrapping,EditorState.readOnly.of(true),EditorView.contentAttributes.of({'aria-label':next}),syntaxHighlighting(defaultHighlightStyle),...(/\.(bib|csv|txt|md)$/i.test(next)?[]:[StreamLanguage.define(stex)])]}));
      if(line)jumpTo(view,view.state.doc.line(Math.max(1,Math.min(line,view.state.doc.lines))).from);
    }catch(e){if(wanted.current===next)setError((e as Error).message);}
  },[token,t]);
  useEffect(()=>{
    editor.current=new EditorView({parent:host.current!});let open=true;
    void sharedReport(token).then(async value=>{
      if(!open)return;setReport(value);document.title=`${value.title} · Aztex`;
      const main=value.files.find(file=>/(^|\/)main\.tex$/i.test(file.path))||value.files.find(file=>/\.tex$/i.test(file.path))||value.files.find(file=>isText(file.path));if(main)void show(main.path);
      const has=(name:string)=>value.preview.some(file=>file.path===name);
      if(!has('preview.pdf')){setSide('source');return;}
      const bytes=await sharedBytes(token,'preview.pdf',true);if(!open)return;
      setAddress(URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>],{type:'application/pdf'})));const loaded=await pdfjs.getDocument({data:bytes.slice()}).promise;if(open)setPdf(loaded);
      if(has('preview.synctex.gz'))positions.current=parseSynctex(await unpack(await sharedBytes(token,'preview.synctex.gz',true)));
    }).catch(e=>{if(open)setError((e as Error).message);});
    const measure=new ResizeObserver(()=>{const wide=pages.current?.clientWidth||0;if(wide)setWidth(Math.min(wide-32,1100));});measure.observe(pages.current!);
    return()=>{open=false;measure.disconnect();editor.current?.destroy();};
  },[token,show]);
  const point=(page:number,x:number,y:number)=>{const place=positions.current?.reverse(page,x,y),file=place&&report?.files.find(item=>item.path===place.file.replace(/^\/+/,''));if(file){setSide('source');void show(file.path,place.line);}};
  return <main className='az-shared' data-side={side}>
    <header><a href={`${__BASE_PATH__}/`} aria-label='Aztex'><img src={`${__BASE_PATH__}/aztex-icon-192.png`} alt='' width='28' height='28'/></a><div><h1>{report?.title||t('Opening report')}</h1>{report&&<p>{t('Shared by {{name}} · View only',{name:report.inviter})}</p>}</div>
      <div className='az-shared-sides' role='group'><button aria-pressed={side==='pdf'} onClick={()=>setSide('pdf')}>PDF</button><button aria-pressed={side==='source'} onClick={()=>setSide('source')}>{t('Source')}</button></div>
      {address&&<a className='az-button' href={address} download={`${report?.title||'report'}.pdf`}>{t('Download PDF')}</a>}</header>
    {error&&<p className='az-error' role='alert'>{t(error)}</p>}
    <div className='az-shared-body'>
      <section className='az-shared-source'><nav aria-label={t('Files')}>{report?.files.map(file=><button key={file.path} aria-current={file.path===path||undefined} onClick={()=>void show(file.path)}>{file.path}</button>)}</nav><div className='az-shared-text' ref={host} hidden={Boolean(picture)}/>{picture&&<figure><img src={picture} alt={path}/></figure>}</section>
      <section className='az-shared-pdf' ref={pages} aria-label='PDF'>{pdf&&width>0?Array.from({length:pdf.numPages},(_,index)=><Page key={index} pdf={pdf} number={index+1} width={width} onPoint={point}/>):report&&!error&&<p role='status'>{report.preview.some(file=>file.path==='preview.pdf')?t('Loading the PDF…'):t('The author has not saved a PDF yet. You can still read the source.')}</p>}</section>
    </div>
  </main>;
}
