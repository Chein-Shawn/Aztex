import {useState} from 'react';
import {useTranslation} from 'react-i18next';
import Modal from '../common/Modal';
import {ShareIcon} from '../common/Icons';
import {cloudJSON,LAB_API} from './cloudRuntime';
import {connectDraft} from './connectDraft';
import {peerReport} from './peerRepository';
import ShareReport from './ShareReport';
import '../../styles/share.css';

/** Sharing works through GitHub, so a draft kept on this device is connected first. */
export default function ShareButton({id,local}:{id:string;local:boolean}) {
  const {t}=useTranslation(),[open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const report=local?undefined:peerReport(id);
  async function connect(){setBusy(true);setError('');try{await connectDraft(id);}catch(e){setError((e as Error).message);setBusy(false);}}
  // Sharing needs GitHub, which the single-machine edition does not have.
  if(!LAB_API)return null;
  return <>
    <button type='button' className='button az-share-trigger' title={t('Share this report')} aria-label={t('Share this report')} onClick={()=>setOpen(true)}><ShareIcon/><span>{t('Share')}</span></button>
    {open&&report&&<ShareReport repo={report.repo.full_name} title={report.title} owner={report.repo.permissions?.admin!==false} prepare={async()=>{if(report.status().pending)await cloudJSON(`/projects/${id}/backup`,{});await report.backupPreview();}} onClose={()=>setOpen(false)}/>}
    {open&&local&&<Modal isOpen onClose={()=>setOpen(false)} title={t('Share this report')} size='small'><div className='az-share'>
      <p>{t('This report is only on this device. Connect GitHub to keep a private copy there, then you can share it.')}</p>
      {error&&<p className='az-error' role='alert'>{t(error)}</p>}
      <button type='button' className='az-button az-primary' disabled={busy} onClick={()=>void connect()}>{t(busy?'Saving the latest edits…':'Connect GitHub')}</button>
    </div></Modal>}
  </>;
}
