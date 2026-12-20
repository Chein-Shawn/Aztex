import {useState} from 'react';
import {useTranslation} from 'react-i18next';
import {templates,filesFromUpload,saveReportDraft,type DraftFile} from './reportDraft';
import {WorkspaceIcon} from './WorkspaceChrome';
export default function StartReport({onPrepared,compact=false}:{onPrepared:()=>void|Promise<void>;compact?:boolean}){
  const {t}=useTranslation(),[selected,setSelected]=useState('article'),[files,setFiles]=useState<DraftFile[]>(),[name,setName]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  async function upload(list:FileList|null){if(!list)return;setBusy(true);setError('');try{setFiles(await filesFromUpload([...list]));setSelected('upload');setName(list[0].name.replace(/\.(zip|tex)$/i,''));}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  async function begin(){setBusy(true);setError('');try{await saveReportDraft({name:name.trim()||t(templates.find(item=>item.id===selected)?.name||'Untitled report'),...(selected==='upload'?{files}:{template:selected})});await onPrepared();setBusy(false);}catch(e){setError((e as Error).message);setBusy(false);}}
  return <section className={`az-start-report ${compact?'is-compact':''}`}>
    {!compact&&<><p className='az-eyebrow'>Aztex</p><h1>{t('Open a LaTeX report')}</h1><p className='az-start-description'>{t('Upload your files or choose a template. Start editing without signing in.')}</p></>}
    <label className='az-upload-zone' onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();void upload(e.dataTransfer.files);}}>
      <WorkspaceIcon name='plus'/><strong>{t('Upload LaTeX files or ZIP')}</strong><span>{files?t('{{count}} files selected',{count:files.length}):t('Choose files, or drag them here. Up to 100 MiB.')}</span><input type='file' multiple aria-label={t('Upload LaTeX files or ZIP')} onChange={e=>void upload(e.target.files)} disabled={busy}/>
    </label>
    <div className='az-template-heading'><h2>{t('Templates')}</h2><span>{t('Editable examples')}</span></div>
    <div className='az-template-grid'>{templates.map((item,index)=><div className='az-template-card' key={item.id}><button type='button' key={item.id} className={`az-template ${selected===item.id?'is-selected':''}`} aria-pressed={selected===item.id} onClick={()=>{setSelected(item.id);setFiles(undefined);setName(t(item.name));}} disabled={busy}>
      <span className={`az-paper-preview az-paper-${index}`}><span/><b>{t(item.name)}</b><i/><i/><i/><em>∫ f(x) dx</em><i/><i/></span><strong>{t(item.name)}</strong><span>{t(item.description)}</span><small>{t(item.tag)}</small>
    </button><a className='az-template-preview-link' href={`${__BASE_PATH__}/templates/previews/${item.id}.pdf`} target='_blank' rel='noreferrer'>{t('Preview PDF')} ↗</a></div>)}</div>
    <div className='az-start-footer'><label className='az-field'>{t('Report name')}<input value={name} onChange={e=>setName(e.target.value)} placeholder={t(templates.find(item=>item.id===selected)?.name||'Untitled report')} maxLength={100}/></label><button type='button' className='az-button az-primary' disabled={busy} onClick={()=>void begin()}>{busy?<span className='az-spinner'/>:<WorkspaceIcon name='arrow'/>}{t('Continue with this report')}</button></div>
    {error&&<p className='az-error' role='alert'>{t(error)}</p>}
    <p className='az-fine-print'>{t('Files stay on this device. Connect GitHub when you want backup or collaboration.')}</p>
  </section>;
}
