import {useState} from 'react';
import {useTranslation} from 'react-i18next';
import {downloadMacAISetup} from './localAIConnection';
export default function MacAISetup({project,provider='codex'}:{project?:string;provider?:string}){
  const {t}=useTranslation(),[busy,setBusy]=useState(false),[error,setError]=useState('');
  return <div className='az-ai-start'>
    <button className='az-button az-primary' disabled={busy} onClick={()=>{setBusy(true);void downloadMacAISetup(project,provider).catch(e=>setError(e.message)).finally(()=>setBusy(false));}}>{t(busy?'Preparing Mac assistant…':'Download and start the assistant')}</button>
    <p className='az-fine-print'>{t('Open the ZIP, double-click Start-Aztex.command, and it connects by itself. No Terminal, no administrator password.')} <a href='https://support.apple.com/guide/mac-help/mh40616/mac' target='_blank' rel='noreferrer'>{t('If macOS blocks it')}</a></p>
    {error&&<p className='az-error' role='alert'>{t(error)}</p>}
  </div>;
}
