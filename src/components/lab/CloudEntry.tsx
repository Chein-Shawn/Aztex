import {startOpenMeasurement} from './performance';
import {createLocalWorkspace} from './localWorkspace';
import {isLocalWorkspace} from './localWorkspaceIndex';
import StartReport from './StartReport';
import {activeReportDraft} from './reportDraft';
import {lazy,Suspense,useEffect,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import i18next from '@/i18n';
import {authService} from '../../services/AuthService';
import {LAB_API,cloudJSON,cloudRuntime,CloudError,repositoryName} from './cloudRuntime';
import {enablePeerRepositories} from './peerRepository';
import WorkspaceChrome,{WorkspaceIcon} from './WorkspaceChrome';
import GitHubPermissionHelp from './GitHubPermissionHelp';
import {openCloudProject} from './cloudProjects';
import {saveWorkspaceIntent} from './workspaceFlow';
import ReportOpeningProgress from './ReportOpeningProgress';
import ReportSetupFailure from './ReportSetupFailure';
import {OpeningCancelled,ReportSetupError,type ReportProgress} from './reportProgress';
import '../../styles/vocaldive-lab.css';
import '../../styles/home.css';

import InvitePage from './InvitePage';
import {forgetShare,rememberedShare,shareInfo,tokenIn,type ShareInfo} from './shareLinks';
import {consumeGithubReturn} from './workspaceFlow';

const App=lazy(()=>import('../../App'));
const SharedView=lazy(()=>import('./SharedView'));
// Someone who was signed in here last time sees "checking", not the page for visitors.
const SIGNED_IN='aztex-signed-in',PENDING='vocaldive-pending-report';
const expectsSignIn=()=>localStorage.getItem(SIGNED_IN)==='1'||new URLSearchParams(location.search).get('auth')==='complete';
const clearAddress=()=>history.replaceState(null,'',location.pathname+location.search);
export default function CloudEntry() {
  const {t}=useTranslation();
  const [state,setState]=useState<'checking'|'loading'|'login'|'ready'|'error'|'invite'|'view'>(()=>tokenIn(location.hash)||expectsSignIn()?'checking':'login');
  const [message,setMessage]=useState('');
  const [configured,setConfigured]=useState(false);
  const [progress,setProgress]=useState<ReportProgress>(),[opening,setOpening]=useState('');
  const [setupError,setSetupError]=useState<ReportSetupError>();
  const [invitation,setInvitation]=useState<{token:string;info?:ShareInfo;login?:string;failure?:string}>();
  const started=useRef(false);
  // Pasting a link into a tab that already shows Aztex changes only the part after #.
  useEffect(()=>{const changed=()=>{if(tokenIn(location.hash))location.reload();};window.addEventListener('hashchange',changed);return()=>window.removeEventListener('hashchange',changed);},[]);
  const localFlow=useRef(false);
  useEffect(()=>{
    if(started.current)return;started.current=true;
    void (async()=>{
      await i18next.changeLanguage(localStorage.getItem('vocaldive-language')||'zh-Hant');
      const shared=tokenIn(location.hash)||(new URLSearchParams(location.search).get('auth')==='complete'?rememberedShare():undefined);
      if(shared){
        try{
          const info=await shareInfo(shared);
          if(info.kind==='view'){forgetShare();setInvitation({token:shared,info});setState('view');return;}
          const user=await cloudJSON('/me').catch(error=>{if(error instanceof CloudError&&error.status===401)return undefined;throw error;});
          setInvitation({token:shared,info,login:user?.login});
        }catch(error){forgetShare();setInvitation({token:shared,failure:(error as Error).message});}
        setState('invite');return;
      }
      const join=location.hash.match(/^#report:([\w.-]+\/[\w.-]+)$/)?.[1];
      if(join)sessionStorage.setItem(PENDING,join);
      const cachedLocal=location.hash.match(/^#yjs:([0-9a-f-]{36})/)?.[1];
      if(cachedLocal&&isLocalWorkspace(cachedLocal)&&!join){await authService.cacheLocalIdentity();setState('ready');return;}
      try {
        const health=await cloudJSON('/health').catch(()=>({configured:false,mode:'peer'}));setConfigured(health.configured);
        if(localFlow.current)return;
        if(!health.configured){await authService.cacheLocalIdentity();if(location.hash.match(/^#yjs:([0-9a-f-]{36})/)?.[1]&&isLocalWorkspace(location.hash.slice(5).split('&')[0]))setState('ready');else setState('login');return;}
        if(health.mode!=='peer')throw new Error('This deployment does not support browser-owned report storage.');
        enablePeerRepositories();
        let user;
        try{user=await cloudJSON('/me');}catch(error){if(error instanceof CloudError&&error.status===401){localStorage.removeItem(SIGNED_IN);await authService.cacheLocalIdentity();const local=location.hash.match(/^#yjs:([0-9a-f-]{36})/)?.[1];setState(local&&isLocalWorkspace(local)?'ready':'login');return;}throw error;}
        if(localFlow.current)return;
        localStorage.setItem(SIGNED_IN,'1');
        cloudRuntime.user=user;
        await authService.cacheGithubIdentity(user);
        const wanted=sessionStorage.getItem(PENDING)||undefined;
        const current=location.hash.match(/^#yjs:([0-9a-f-]{36})/)?.[1];
        // Verify cloud permission before exposing any cached report content.
        const fullName=wanted||(current?repositoryName(current):'');
        if(fullName){await openReport(fullName,Boolean(wanted));return;}
        if(current&&!isLocalWorkspace(current))clearAddress();
        setState('ready');
      }catch(error){if(localFlow.current)return;if(error instanceof ReportSetupError)setSetupError(error);setMessage(error instanceof Error?error.message:t('Could not open the cloud workspace'));setState('error');}
    })();
  },[t]);
  const opener=useRef<AbortController>(undefined);
  // Leaving a report that will not open must always lead somewhere: the report list.
  const toReports=()=>{sessionStorage.removeItem(PENDING);clearAddress();setSetupError(undefined);setMessage('');setState('ready');};
  async function openReport(fullName:string,invited:boolean,takeover=false){
    const controller=new AbortController();opener.current=controller;
    setOpening(fullName);setProgress({stage:'verify'});setSetupError(undefined);setMessage('');setState('loading');
    try{
      const report=await openCloudProject(fullName,setProgress,undefined,undefined,{signal:controller.signal,takeover});
      // A retry may still carry the address of the invitation; the editor opens what the address names.
      if(!location.hash.startsWith(`#yjs:${report.id}`))history.replaceState(null,'',`#yjs:${report.id}`);
      sessionStorage.removeItem(PENDING);setState('ready');
    }catch(error){
      // Never try the same report again by itself on the next visit.
      sessionStorage.removeItem(PENDING);
      if(error instanceof OpeningCancelled){toReports();return;}
      const problem=error as ReportSetupError;
      if(problem.reason==='empty'){saveWorkspaceIntent({kind:'create',title:fullName.split('/')[1],createdRepository:fullName});toReports();return;}
      if(invited&&[403,404].includes(problem.status)){saveWorkspaceIntent({kind:'connect',repository:fullName});toReports();return;}
      if(error instanceof ReportSetupError)setSetupError(error);
      setMessage(error instanceof Error?error.message:t('Could not open the cloud workspace'));setState('error');
    }
  }
  if(import.meta.env?.VITE_LAB_OFFLINE==='1')return <Suspense fallback={<p>Loading…</p>}><App/></Suspense>;
  if(state==='view'&&invitation)return <Suspense fallback={<p>{t('Opening your workspace…')}</p>}><SharedView token={invitation.token}/></Suspense>;
  if(state==='invite'&&invitation)return <InvitePage {...invitation} onJoined={repo=>{forgetShare();consumeGithubReturn();location.hash=`#report:${repo}`;location.reload();}}/>;
  if(state==='ready')return <Suspense fallback={<p>{t('Opening your workspace…')}</p>}><App/></Suspense>;
  if(state==='login')return <WorkspaceChrome login actions={<a className='az-button az-primary' href={configured?`${LAB_API}/auth/start`:undefined}>{t('Sign in')}</a>}>
    <main className='az-start-layout'>
      {message&&<p className='az-error' role='alert'>{t(message)}</p>}
      <StartReport onPrepared={async()=>{localFlow.current=true;try{const draft=await activeReportDraft();if(!draft)return;startOpenMeasurement(draft.template?'template':'upload');setState('loading');const id=await createLocalWorkspace(draft,setProgress);history.replaceState(null,'',`#yjs:${id}`);setState('ready');}catch(error){setMessage((error as Error).message);setState('login');}}}/>
      <div className='az-login-help'><GitHubPermissionHelp/></div>
    </main>
  </WorkspaceChrome>;
  return <WorkspaceChrome login>
    <main className='az-login-content'>
      <section className='az-login-panel' data-state={state}>
        <span className='az-login-symbol'><WorkspaceIcon name='report'/></span>
        {state==='error'?<>
          <h2>{t('This report did not open')}</h2>
          {setupError?<ReportSetupFailure error={setupError} onRetry={()=>void openReport(opening,false)} onTakeover={()=>void openReport(opening,false,true)} onLeave={toReports}/>
            :<><div className='az-error' role='alert'>{t(message)}</div><div className='az-setup-actions'><button className='az-button az-primary' onClick={()=>location.reload()}>{t('Try again')}</button></div></>}
        </>:opening||progress?<>
          <h2>{t('Opening report')}</h2>
          <ReportOpeningProgress repository={opening||t('Opening report')} progress={progress} onCancel={opening?()=>opener.current?.abort(new OpeningCancelled()):undefined}/>
        </>:<><h2>{t('Checking your sign-in')}</h2><p className='az-loading' role='status'><span className='az-spinner'/>{t('One moment…')}</p></>}
      </section>
    </main>
  </WorkspaceChrome>;
}
