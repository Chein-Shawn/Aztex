import {t} from '@/i18n';
import {startOpenMeasurement} from './performance';
import {useState} from 'react';
import VisitorHome from './VisitorHome';
import {activeReportDraft} from './reportDraft';
import {createLocalWorkspace} from './localWorkspace';
import {LAB_API} from './cloudRuntime';
export default function LocalHome({onOpenProject}:{onOpenProject:(url:string)=>void}){
  const [error,setError]=useState(''),[busy,setBusy]=useState(false);
  async function openDraft(){setBusy(true);setError('');try{const draft=await activeReportDraft();if(draft){startOpenMeasurement(draft.template?'template':'upload');onOpenProject(`yjs:${await createLocalWorkspace(draft)}`);}}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  return <VisitorHome signIn={LAB_API?`${LAB_API}/auth/start`:undefined} error={error} onPrepared={openDraft} onOpenDraft={id=>onOpenProject(`yjs:${id}`)}>
    {busy&&<p role='status'><span className='az-spinner'/> {t("Creating a local workspace…")}</p>}
  </VisitorHome>;
}
