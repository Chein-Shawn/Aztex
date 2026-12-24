import {useEffect,useState,type CSSProperties} from 'react';
import {createPortal} from 'react-dom';
import {useTranslation} from 'react-i18next';
import {cloudJSON,peerSocket} from './cloudRuntime';
import {peerReport,peerStatusEvent,startPeerSession} from './peerRepository';
import type {CloudStatus} from './cloudProjects';
import CloudReview from './CloudReview';
import {WorkspaceIcon} from './WorkspaceChrome';
import {goToPlace,readPlaces,sharePlace,type PeerPlace} from './peerPlaces';
import '../../styles/share.css';
/** Backup state and co-authors, shown beside the report's name. Anything that needs attention gets a row below. */
export default function CloudBar({id,slot}:{id:string;slot:HTMLElement|null}) {
  const [merged,setMerged]=useState('');
  const {t}=useTranslation();const [status,setStatus]=useState<CloudStatus>(()=>peerReport(id).status());const [notices,setNotices]=useState(false);const [people,setPeople]=useState<PeerPlace[]>([]);const [error,setError]=useState('');const [review,setReview]=useState(false);const [busy,setBusy]=useState(false);
  useEffect(()=>{
    const report=peerReport(id);let stopped=false,retry:ReturnType<typeof setTimeout>|undefined,ws:WebSocket|undefined;
    const changed=(event:Event)=>{const value=(event as CustomEvent<CloudStatus>).detail;if(value.id===id)setStatus(value);};
    window.addEventListener(peerStatusEvent,changed);
    const mergeNotice=(event:Event)=>{const value=(event as CustomEvent).detail;if(value.id===id)setMerged(t('Changes from GitHub were merged: {{files}}.',{files:value.paths.join(', ')}));};window.addEventListener('aztex-auto-merged',mergeNotice);
    const cleanup=startPeerSession(id);
    const awareness=report.provider?.awareness,stopSharing=awareness?sharePlace(awareness):undefined;
    const count=()=>setPeople(old=>{const next=awareness?readPlaces(awareness):[];return JSON.stringify(old)===JSON.stringify(next)?old:next;});
    report.provider?.awareness.on('change',count);count();
    const stoppedAccess=()=>setError(t('Repository access could not be confirmed. Collaboration stopped; your local copy remains.'));
    window.addEventListener('aztex-access-stopped',stoppedAccess);
    function connect(){
      ws=new WebSocket(peerSocket('events',id));
      ws.onopen=()=>{setNotices(true);void report.checkRemote().then(()=>report.refreshPending()).catch(e=>report.fail(e));};
      ws.onmessage=event=>{try{const message=JSON.parse(event.data);if(message.type==='github-push')void report.checkRemote().then(()=>report.refreshPending()).catch(e=>report.fail(e));if(message.type==='access-revoked'||message.type==='access-unverified')stoppedAccess();}catch{}};
      ws.onclose=()=>{if(stopped)return;setNotices(false);retry=setTimeout(connect,15000);};
      ws.onerror=()=>setNotices(false);
    }
    connect();
    const online=()=>{clearTimeout(retry);ws?.close();connect();};
    window.addEventListener('online',online);
    // Edits that are not backed up yet should survive a full disk. Firefox would ask, so not there.
    if(!/firefox/i.test(navigator.userAgent))void navigator.storage?.persist?.().catch(()=>false);
    return()=>{stopped=true;stopSharing?.();cleanup();clearTimeout(retry);ws?.close();report.provider?.awareness.off('change',count);window.removeEventListener(peerStatusEvent,changed);window.removeEventListener('aztex-auto-merged',mergeNotice);window.removeEventListener('aztex-access-stopped',stoppedAccess);window.removeEventListener('online',online);};
  },[id,t]);
  async function backup(){setBusy(true);try{setStatus(await cloudJSON(`/projects/${id}/backup`,{}));setError('');}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  const saved=status.savedAt?new Date(status.savedAt).toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'}):'';
  const label=status.saving?t('Saving to GitHub…'):status.pending||!saved?t('Not backed up yet'):t('Backed up {{time}}',{time:saved});
  const problem=error||status.error||'';
  return <>
    {slot&&createPortal(<>
      <button type='button' className={`az-backup-state ${status.pending?'is-pending':''}`} disabled={busy||status.saving||Boolean(status.conflict)} title={`${t('Back up to GitHub now')}${status.head?` · ${status.head.slice(0,7)}`:''}${notices?'':`\n${t('Changes made directly on GitHub are checked at the next backup.')}`}`} onClick={()=>void backup()}>
        {status.saving||busy?<span className='az-spinner'/>:<WorkspaceIcon name={status.pending?'upload':'check'}/>}<span role='status'>{label}</span></button>
      {people.map(person=><button type='button' key={person.client} className='az-peer' style={{'--peer':person.color} as CSSProperties} disabled={!person.path} title={person.path?t('Go to where they are writing'):undefined} onClick={()=>void goToPlace(person)}><i/>{person.name||t('Collaborator')}{person.path&&<span>{t('{{file}} line {{line}}',{file:person.path.replace(/^\//,''),line:person.line})}</span>}</button>)}
    </>,slot)}
    {(status.conflict||merged||problem)&&<section className='lab-cloud-status' aria-label={t('Cloud backup status')}>
      {problem&&<p role='alert'>{t(problem)}</p>}
      {merged&&<p role='status' className='is-calm'>{merged}<button type='button' className='az-text-button' onClick={()=>setMerged('')}>{t('Dismiss')}</button></p>}
      {status.conflict&&<button type='button' className='button primary' onClick={()=>setReview(true)}>{t('Review GitHub changes')}</button>}
    </section>}
    {review&&<CloudReview id={id} onClose={()=>setReview(false)}/>}
  </>;
}
