import {t} from '@/i18n';
import {useEffect,useState} from 'react';
import type {ReportProgress} from './reportProgress';
import {prepareWorkspaceBackup} from './localWorkspace';
import {LAB_API,cloudRuntime} from './cloudRuntime';
import {saveWorkspaceIntent} from './workspaceFlow';
export default function LocalWorkspaceBar({id}:{id:string}){
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[assets,setAssets]=useState<ReportProgress>();
  useEffect(()=>{const listener=(event:Event)=>{const detail=(event as CustomEvent).detail;if(detail?.id!==id)return;if(detail.progress.error){setAssets(undefined);setError(t('Template preparation failed: {{reason}}',{reason:t(detail.progress.error)}));}else setAssets(detail.progress.stage==='finish'?undefined:detail.progress);};window.addEventListener('aztex-template-progress',listener);return()=>window.removeEventListener('aztex-template-progress',listener);},[id]);
  async function connect(){setBusy(true);setError('');try{
    const draft=await prepareWorkspaceBackup(id);saveWorkspaceIntent({kind:'create',title:draft.name});
    if(cloudRuntime.user)location.assign(location.pathname+'?connect=github');else location.assign(`${LAB_API}/auth/start`);
  }catch(e){setError((e as Error).message);setBusy(false);}}
  return <section className='lab-cloud-status az-local-status'><strong>{t("Only on this device · Not backed up to GitHub")}</strong>{assets?<span className='az-template-progress' role='status'>{t(assets.stage==='template'?'Preparing compiler assets · Step 1 of 2: download':'Preparing compiler assets · Step 2 of 2: save files')}{assets.stage==='template'?<progress aria-label={t('Template download')} max={assets.totalBytes||undefined} value={assets.totalBytes?assets.loadedBytes:undefined}/>:<progress aria-label={t('Template files')} max={assets.total} value={assets.completed}/>}</span>:<span>{t("Connect AI independently; GitHub sign-in is optional.")}</span>}<button className='az-button' onClick={()=>void connect()} disabled={busy}>{busy?t("Saving the latest edits…"):t("Connect GitHub for backup / collaboration")}</button>{error&&<p role='alert'>{t(error)}</p>}</section>;
}
