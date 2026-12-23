import {useEffect,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {templates,readUpload,saveReportDraft,SeveralReports,type DraftFile} from './reportDraft';
import {WorkspaceIcon} from './WorkspaceChrome';
import type {PaperScene} from './paperScene';
const asset=(path:string)=>`${__BASE_PATH__}/templates/${path}`;
// A page that moves is an extra: skip it for people who asked for less motion or less data.
const plain=()=>matchMedia('(prefers-reduced-motion: reduce)').matches||Boolean((navigator as {connection?:{saveData?:boolean}}).connection?.saveData);
export default function StartReport({onPrepared,compact=false}:{onPrepared:()=>void|Promise<void>;compact?:boolean}){
  const {t}=useTranslation(),[starting,setStarting]=useState(''),[error,setError]=useState(''),[lifted,setLifted]=useState(-1),[live,setLive]=useState(false);
  const canvas=useRef<HTMLCanvasElement>(null),slots=useRef<(HTMLElement|null)[]>([]),scene=useRef<PaperScene|undefined>(undefined),busy=Boolean(starting);
  useEffect(()=>{
    const target=canvas.current;if(compact||!target||typeof matchMedia!=='function'||plain())return;
    let closed=false;const lost=()=>{setLive(false);scene.current?.dispose();scene.current=undefined;};
    const start=()=>void import('./paperScene').then(({mountPapers})=>closed?undefined:mountPapers(target,templates.map((item,index)=>({slot:slots.current[index]!,page:asset(`previews/${item.id}.jpg`),source:asset(`entries/${item.id}.tex`)})),()=>{if(!closed)setLive(true);}))
      .then(ready=>{if(closed)ready?.dispose();else scene.current=ready;}).catch(()=>{if(!closed)setLive(false);});
    const timer=setTimeout(start,250);target.addEventListener('papers-lost',lost);
    return()=>{closed=true;clearTimeout(timer);target.removeEventListener('papers-lost',lost);scene.current?.dispose();scene.current=undefined;};
  },[compact]);
  const lift=(index:number,on:boolean)=>{setLifted(old=>on?index:old===index?-1:old);scene.current?.lift(index,on);};
  async function begin(id:string,name:string,files?:DraftFile[]){
    setStarting(id);setError('');
    try{await saveReportDraft({name,...(files?{files}:{template:id})});await onPrepared();}
    catch(e){setError((e as Error).message);}finally{setStarting('');}
  }
  const [several,setSeveral]=useState<{files:File[];names:string[]}>();
  async function upload(files:File[],choice?:number){
    if(!files.length||busy)return;setStarting('upload');setError('');setSeveral(undefined);
    try{const found=await readUpload(files,choice);await begin('upload',found.name||files[0].name.replace(/\.(zip|tex)$/i,'').slice(0,100)||t('Untitled report'),found.files);}
    catch(e){if(e instanceof SeveralReports)setSeveral({files,names:e.names});else setError((e as Error).message);setStarting('');}
  }
  const open=(index:number)=>{if(busy)return;scene.current?.pick(index);void begin(templates[index].id,t(templates[index].name));};
  return <section className={`az-start-report ${compact?'is-compact':'az-desk'}`}>
    {!compact&&<header className='az-desk-head'><h1>{t('Open a LaTeX report')}</h1><p>{t('Upload your files or choose a template. Start editing without signing in.')}</p></header>}
    <div className={`az-papers ${live?'is-live':''}`}>
      {!compact&&<canvas ref={canvas} aria-hidden='true'/>}
      {templates.map((item,index)=><div className={`az-paper ${lifted===index?'is-lifted':''}`} key={item.id} onPointerEnter={()=>lift(index,true)} onPointerLeave={()=>lift(index,false)}>
        <button type='button' className='az-template' aria-label={t('Start with {{name}}',{name:t(item.name)})} title={t('Double-click to start')} disabled={busy} onDoubleClick={()=>open(index)} onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();open(index);}}} onFocus={()=>lift(index,true)} onBlur={()=>lift(index,false)}>
          <span className='az-sheet' ref={node=>{slots.current[index]=node;}}><img src={asset(`previews/${item.id}.jpg`)} alt='' draggable={false}/></span>
        </button>
        <h2>{t(item.name)}</h2><p>{t(item.description)}</p>
        <div className='az-paper-actions'><button type='button' className='az-button az-primary' disabled={busy} onClick={()=>open(index)}>{starting===item.id&&<span className='az-spinner'/>}{t('Start editing')}</button><a className='az-button az-quiet' href={asset(`previews/${item.id}.pdf`)} target='_blank' rel='noreferrer'>{t('Preview PDF')}</a></div>
      </div>)}
    </div>
    <label className='az-drop' onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();void upload([...e.dataTransfer.files]);}}>
      {starting==='upload'?<span className='az-spinner'/>:<WorkspaceIcon name='plus'/>}<strong>{t('Upload LaTeX files or ZIP')}</strong><span>{t('Choose files, or drag them here. Up to 100 MiB.')}</span><input type='file' multiple aria-label={t('Upload LaTeX files or ZIP')} onChange={e=>{const files=[...e.target.files||[]];e.target.value='';void upload(files);}} disabled={busy}/>
    </label>
    {several&&<div className='az-several' ref={element=>element?.scrollIntoView({block:'nearest'})}><strong>{t('This archive holds several reports. Choose one to open.')}</strong>{several.names.map((name,index)=><button type='button' className='az-button' key={index} onClick={()=>void upload(several.files,index)}><WorkspaceIcon name='report'/>{name}</button>)}</div>}
    {error&&<p className='az-error' role='alert'>{t(error)}</p>}
    <p className='az-desk-note'>{t('Files stay on this device. Connect GitHub when you want backup or collaboration.')}</p>
  </section>;
}
