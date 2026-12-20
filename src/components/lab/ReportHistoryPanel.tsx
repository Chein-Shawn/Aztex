import {useEffect,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import Modal from '../common/Modal';
import {peerReport} from './peerRepository';
import {reportVersions,copyReportVersion,type ReportVersion} from './versionService';
import {repositoryCapabilities} from './repositoryService';
import {cloudRuntime} from './cloudRuntime';
export default function ReportHistory({id,onClose}:{id:string;onClose:()=>void}){
  const {t}=useTranslation(),report=peerReport(id),[versions,setVersions]=useState<ReportVersion[]>([]),[selected,setSelected]=useState<ReportVersion>(),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[confirm,setConfirm]=useState(false),[canCreate,setCanCreate]=useState(false),[page,setPage]=useState(1),[more,setMore]=useState(true);
  const copyId=useRef({version:'',id:crypto.randomUUID()});
  useEffect(()=>{void reportVersions(report.repo.full_name).then(items=>{setVersions(items);setMore(items.length===20);}).catch(e=>setError(e.message));void repositoryCapabilities(cloudRuntime.user!.appSlug).then(cap=>setCanCreate(cap.canCreate)).catch(()=>{});},[id]);
  async function saveCurrent(){const status=await report.backup();if(status.pending||status.conflict)throw new Error('Review GitHub differences before restoring or copying a version.');}
  async function restore(){if(!selected)return;setBusy(true);setError('');try{await saveCurrent();const before=report.head,result=await report.restoreVersion(selected.sha);setMessage(t(result.head===before?'The report already matches this version.':'Version restored as a new commit. Previous history is preserved.'));setConfirm(false);setVersions(await reportVersions(report.repo.full_name));}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  async function copy(){if(!selected)return;setBusy(true);setError('');try{await saveCurrent();const snapshot=await report.versionFiles(selected.sha);if(copyId.current.version!==selected.sha)copyId.current={version:selected.sha,id:crypto.randomUUID()};const repo=await copyReportVersion(`${report.repo.name||'Report'} ${selected.sha.slice(0,8)}`,copyId.current.id,snapshot.files,(done,total)=>setMessage(t('Copying {{done}} / {{total}} files',{done,total})));location.assign(`${location.origin}${location.pathname}#report:${repo.full_name}`);location.reload();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  return <Modal isOpen onClose={()=>{if(!busy)onClose();}} title={t('Version history')} size='large'><div className='az-history'>
    <p>{t('Each entry is a GitHub commit. Restore creates a new commit; a copy becomes a separate private report.')}</p>
    <p className='az-fine-print'>{t('History shows the Git commit author. A collaborative backup can contain several people’s edits.')}</p>
    <div className='az-version-list'>{versions.map(version=><button key={version.sha} className={selected?.sha===version.sha?'is-selected':''} onClick={()=>{setSelected(version);setConfirm(false);}} disabled={busy}><span className='az-avatar'>{version.author.slice(0,1).toUpperCase()}</span><span><strong>{version.message.split('\n')[0]}</strong><small>{version.author} · {new Date(version.date).toLocaleString()}</small></span><code>{version.sha.slice(0,8)}</code></button>)}</div>
    {more&&<button className='az-button' onClick={()=>{const next=page+1;void reportVersions(report.repo.full_name,next).then(items=>{setVersions([...versions,...items]);setPage(next);setMore(items.length===20);}).catch(e=>setError(e.message));}}>{t('Load older versions')}</button>}
    {selected&&<div className='az-version-detail'><strong>{t('Selected version')}: {selected.sha.slice(0,8)}</strong><p>{selected.author} · {new Date(selected.date).toLocaleString()}</p><a href={selected.url} target='_blank' rel='noreferrer'>{t('View file changes on GitHub')} ↗</a>
      {confirm?<div className='az-notice'><p>{t('Replace the current report with this version? Current edits will be backed up first.')}</p><button className='az-button az-primary' disabled={busy} onClick={()=>void restore()}>{t('Confirm restore')}</button><button className='az-button' disabled={busy} onClick={()=>setConfirm(false)}>{t('Cancel')}</button></div>:<div className='az-dialog-actions'><button className='az-button' disabled={busy||selected.sha===report.head} onClick={()=>setConfirm(true)}>{t('Restore this version')}</button><button className='az-button' disabled={busy||!canCreate} onClick={()=>void copy()}>{t('Create a private copy')}</button></div>}
      {!canCreate&&<p className='az-fine-print'>{t('Creating a copy needs the app’s repository creation permission.')}</p>}
    </div>}
    {message&&<p className='az-notice' role='status'>{message}</p>}{error&&<p className='az-error' role='alert'>{t(error)}</p>}
  </div></Modal>;
}
