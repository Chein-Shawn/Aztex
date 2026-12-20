import {t} from '@/i18n';
import {startOpenMeasurement} from './performance';
import {useState} from 'react';
import StartReport from './StartReport';
import WorkspaceChrome from './WorkspaceChrome';
import {activeReportDraft} from './reportDraft';
import {createLocalWorkspace} from './localWorkspace';
import {localWorkspaces} from './localWorkspaceIndex';
export default function LocalHome({onOpenProject}:{onOpenProject:(url:string)=>void}){
  const [error,setError]=useState(''),[busy,setBusy]=useState(false);
  async function openDraft(){setBusy(true);try{const draft=await activeReportDraft();if(draft){startOpenMeasurement(draft.template?'template':'upload');onOpenProject(`yjs:${await createLocalWorkspace(draft)}`);}}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  return <WorkspaceChrome login><main className='az-start-layout'>
    <StartReport onPrepared={openDraft}/>
    {busy&&<p role='status'>{t("Creating a local workspace…")}</p>}{error&&<p role='alert'>{t(error)}</p>}
    <h2>{t("Drafts on this device")}</h2><p>{t("Not backed up to GitHub. Clearing site data removes drafts that have no backup.")}</p>
    {localWorkspaces().map(p=><button className='az-report-row' key={p.id} onClick={()=>onOpenProject(`yjs:${p.id}`)}>{p.name}<span>{t("Open →")}</span></button>)}
  </main></WorkspaceChrome>;
}
