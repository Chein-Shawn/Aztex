import Popover from '../common/Popover';
import {useEffect,useRef,useState,type CSSProperties} from 'react';
import {useTranslation} from 'react-i18next';
import {cloudJSON,peerSocket} from './cloudRuntime';
import {peerReport,peerStatusEvent,startPeerSession} from './peerRepository';
import type {CloudStatus} from './cloudProjects';
import CloudReview from './CloudReview';
import {WorkspaceIcon} from './WorkspaceChrome';
import ReportHistory from './ReportHistoryPanel';
import ShareReport from './ShareReport';
import {goToPlace,readPlaces,sharePlace,type PeerPlace} from './peerPlaces';
import '../../styles/share.css';
export default function CloudBar({id}:{id:string}) {
  const [merged,setMerged]=useState('');
  const [sharing,setSharing]=useState(false);
  const [history,setHistory]=useState(false),[menu,setMenu]=useState(false);const menuRef=useRef<HTMLButtonElement>(null);
  const [invitee,setInvitee]=useState(''),[inviteState,setInviteState]=useState(''),[inviteFallback,setInviteFallback]=useState(false);
  const {t}=useTranslation();const [status,setStatus]=useState<CloudStatus>(()=>peerReport(id).status());const [notices,setNotices]=useState(false);const [people,setPeople]=useState<PeerPlace[]>([]),peers=people.length;const [error,setError]=useState('');const [review,setReview]=useState(false);const [busy,setBusy]=useState(false);
  useEffect(()=>{
    const report=peerReport(id);let stopped=false,retry:ReturnType<typeof setTimeout>|undefined,ws:WebSocket|undefined;
    const changed=(event:Event)=>{const value=(event as CustomEvent<CloudStatus>).detail;if(value.id===id)setStatus(value);};
    window.addEventListener(peerStatusEvent,changed);
    const mergeNotice=(event:Event)=>{const value=(event as CustomEvent).detail;if(value.id===id)setMerged(`已自動整合不重疊的修改：${value.paths.join('、')}。等待 Git 備份。`);};window.addEventListener('aztex-auto-merged',mergeNotice);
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
    return()=>{stopped=true;stopSharing?.();cleanup();clearTimeout(retry);ws?.close();report.provider?.awareness.off('change',count);window.removeEventListener(peerStatusEvent,changed);window.removeEventListener('aztex-auto-merged',mergeNotice);window.removeEventListener('aztex-access-stopped',stoppedAccess);window.removeEventListener('online',online);};
  },[id,t]);
  async function backup(){setBusy(true);try{setStatus(await cloudJSON(`/projects/${id}/backup`,{}));setError('');}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  return <><section className='lab-cloud-status' aria-label={t('Cloud backup status')}>
    <span className='az-connection' title={peers?'':t('No other browser connected. Edits stay local until a peer connects or Git backup succeeds.')}><i className={peers?'is-connected':''}/>{peers?t('{{count}} collaborators connected',{count:peers}):t('Only this browser')}</span>
    {people.map(person=><button key={person.client} className='az-peer' style={{'--peer':person.color} as CSSProperties} disabled={!person.path} title={person.path?t('Go to where they are writing'):undefined} onClick={()=>void goToPlace(person)}><i/>{person.name||t('Collaborator')}{person.path&&<span>{t('{{file}} line {{line}}',{file:person.path.replace(/^\//,''),line:person.line})}</span>}</button>)}
    <strong className={`az-backup-state ${status.pending?'is-pending':''}`} role='status'><WorkspaceIcon name={status.pending?'refresh':'check'}/>{status.saving?t('Saving to GitHub…'):status.pending||!status.savedAt?t('Saved locally · GitHub backup pending'):t('Backed up to GitHub at {{time}}',{time:new Date(status.savedAt).toLocaleTimeString()})}</strong>
    {status.head&&!status.pending&&<a href={`https://github.com/${status.repo.full_name}/commit/${status.head}`} target='_blank' rel='noreferrer'>{status.head.slice(0,7)}</a>}
    <div className='az-backup-actions'><button className='az-button' disabled={busy||status.saving||Boolean(status.conflict)} onClick={()=>void backup()}>{t('Back up now')}</button>
    <button className='az-button az-primary' onClick={()=>setSharing(true)}>{t('Share')}</button>
    <button ref={menuRef} className='az-button' aria-expanded={menu} onClick={()=>setMenu(!menu)}><WorkspaceIcon name='github'/>{t('More')}</button><Popover anchor={menuRef} open={menu} onClose={()=>setMenu(false)} clampHeight className='az-project-popover'><div>
      <button onClick={()=>{setMenu(false);setHistory(true);}}>{t('Version history')}</button>
      <a href={`https://github.com/${status.repo.full_name}`} target='_blank' rel='noreferrer'>{t('Open private repository')}</a>
      <form className='az-invite' onSubmit={event=>{
        event.preventDefault();
        const name=invitee.trim();if(!name||busy)return;
        setBusy(true);setInviteState(t('Inviting {{login}}…',{login:name}));setInviteFallback(false);
        void cloudJSON('/invite',{repo:status.repo.full_name,login:name})
          .then(result=>{setInviteState(result.state==='member'?t('{{login}} already has access. Send them the report link.',{login:name}):t('Invited {{login}}. They accept it inside Aztex.',{login:name}));setInvitee('');})
          .catch(e=>{setInviteState(e.message||t('Could not send the invitation.'));setInviteFallback(true);})
          .finally(()=>setBusy(false));
      }}>
        <label>{t('Invite a collaborator')}<input value={invitee} autoComplete='off' spellCheck={false} placeholder={t('GitHub username')} onChange={event=>setInvitee(event.target.value)} disabled={busy}/></label>
        <button type='submit' disabled={busy||!invitee.trim()}>{t('Invite')}</button>
        {inviteState&&<p role='status'>{inviteState}</p>}
        {inviteFallback&&<a href={`https://github.com/${status.repo.full_name}/settings/access`} target='_blank' rel='noreferrer'>{t('Invite on GitHub instead')}</a>}
      </form>
      <button onClick={()=>navigator.clipboard.writeText(`${location.origin}${location.pathname}#report:${status.repo.full_name}`).then(()=>setError(t('Report link copied.'))).catch(()=>setError(t('Could not copy the invitation link')))}>{t('Copy report link')}</button>
    </div></Popover></div>
    {status.conflict&&<button className='button primary' onClick={()=>setReview(true)}>{t('Review GitHub changes')}</button>}
    {!notices&&<p className='az-notification-warning'>{t('GitHub notifications disconnected. Backup still checks the latest GitHub version.')}</p>}
    {merged&&<p role='status'>{merged}</p>}
    {(error||status.error)&&<p role='alert'>{t(error||status.error||'')}</p>}
  </section>{sharing&&<ShareReport repo={status.repo.full_name} title={peerReport(id).title} owner={peerReport(id).repo.permissions?.admin!==false} prepare={async()=>{if(status.pending)await backup();await peerReport(id).backupPreview();}} onClose={()=>setSharing(false)}/>}{review&&<CloudReview id={id} onClose={()=>setReview(false)}/>} {history&&<ReportHistory id={id} onClose={()=>setHistory(false)}/>}</>;
}
