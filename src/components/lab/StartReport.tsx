import {useEffect,useMemo,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {templates,readUpload,saveReportDraft,SeveralReports,type DraftFile} from './reportDraft';
import {WorkspaceIcon} from './WorkspaceChrome';
import Papers from './Papers';
const asset=(path:string)=>`${__BASE_PATH__}/templates/${path}`;
/** Files to upload and templates to pick. `desk` lies on the coloured top of the home page. */
export default function StartReport({onPrepared,look='page',moving=false}:{onPrepared:()=>void|Promise<void>;look?:'desk'|'page'|'dialog';moving?:boolean}){
  // While the reader is choosing, TeX is fetched and started in the background.
  useEffect(()=>{if(look==='dialog')return;const timer=setTimeout(()=>void import('../../services/LivePreviewService').then(({livePreviewService})=>livePreviewService.getReady()).catch(()=>{}),3000);return()=>clearTimeout(timer);},[look]);
  const {t}=useTranslation(),[starting,setStarting]=useState(''),[error,setError]=useState(''),[over,setOver]=useState(false);
  const busy=Boolean(starting);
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
  const open=(index:number)=>{if(!busy)void begin(templates[index].id,t(templates[index].name));};
  const items=useMemo(()=>templates.map((item,index)=>({
    id:item.id,title:t(item.name),detail:t(item.description),image:asset(`previews/${item.id}.jpg`),source:asset(`entries/${item.id}.tex`),label:t('Start with {{name}}',{name:t(item.name)}),
    actions:<><button type='button' className='az-button az-primary' disabled={busy} onClick={()=>open(index)}>{starting===item.id&&<span className='az-spinner'/>}{t('Start editing')}</button><a className='az-button az-quiet' href={asset(`previews/${item.id}.pdf`)} target='_blank' rel='noreferrer'>{t('Preview PDF')}</a></>,
  })),[t,starting]);
  return <section className={`az-start-report is-${look}`} aria-label={t('Start a new report')}>
    <label className={`az-drop ${over?'is-over':''}`} onDragOver={e=>{e.preventDefault();setOver(true);}} onDragLeave={()=>setOver(false)} onDrop={e=>{e.preventDefault();setOver(false);void upload([...e.dataTransfer.files]);}}>
      {starting==='upload'?<span className='az-spinner'/>:<WorkspaceIcon name='upload'/>}<strong>{t('Upload LaTeX files or ZIP')}</strong><span>{t('Choose files, or drag them here. Up to 100 MiB.')}</span><input type='file' multiple aria-label={t('Upload LaTeX files or ZIP')} onChange={e=>{const files=[...e.target.files||[]];e.target.value='';void upload(files);}} disabled={busy}/>
    </label>
    {several&&<div className='az-several' ref={element=>element?.scrollIntoView?.({block:'nearest'})}><strong>{t('This archive holds several reports. Choose one to open.')}</strong>{several.names.map((name,index)=><button type='button' className='az-button' key={index} onClick={()=>void upload(several.files,index)}><WorkspaceIcon name='report'/>{name}</button>)}</div>}
    {error&&<p className='az-error' role='alert'>{t(error)}</p>}
    <Papers items={items} busy={busy} moving={moving} hint onOpen={open}/>
  </section>;
}
