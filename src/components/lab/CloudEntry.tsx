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
import {ReportSetupError,type ReportProgress} from './reportProgress';
import '../../styles/vocaldive-lab.css';

import InvitePage from './InvitePage';
import {forgetShare,rememberedShare,shareInfo,tokenIn,type ShareInfo} from './shareLinks';
import {consumeGithubReturn} from './workspaceFlow';

const App=lazy(()=>import('../../App'));
const SharedView=lazy(()=>import('./SharedView'));
export default function CloudEntry() {
  const {t}=useTranslation();
  const [state,setState]=useState<'loading'|'login'|'ready'|'error'|'invite'|'view'>(()=>tokenIn(location.hash)?'loading':'login');
  const [message,setMessage]=useState('');
  const [configured,setConfigured]=useState(false);
  const [progress,setProgress]=useState<ReportProgress>();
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
      if(join)sessionStorage.setItem('vocaldive-pending-report',join);
      const cachedLocal=location.hash.match(/^#yjs:([0-9a-f-]{36})/)?.[1];
      if(cachedLocal&&isLocalWorkspace(cachedLocal)&&!join){await authService.cacheLocalIdentity();setState('ready');return;}
      try {
        const health=await cloudJSON('/health').catch(()=>({configured:false,mode:'peer'}));setConfigured(health.configured);
        if(localFlow.current)return;
        if(!health.configured){await authService.cacheLocalIdentity();if(location.hash.match(/^#yjs:([0-9a-f-]{36})/)?.[1]&&isLocalWorkspace(location.hash.slice(5).split('&')[0]))setState('ready');else setState('login');return;}
        if(health.mode!=='peer')throw new Error('This deployment does not support browser-owned report storage.');
        enablePeerRepositories();
        let user;
        try{user=await cloudJSON('/me');}catch(error){if(error instanceof CloudError&&error.status===401){await authService.cacheLocalIdentity();const local=location.hash.match(/^#yjs:([0-9a-f-]{36})/)?.[1];setState(local&&isLocalWorkspace(local)?'ready':'login');return;}throw error;}
        if(localFlow.current)return;
        cloudRuntime.user=user;
        await authService.cacheGithubIdentity(user);
        const wanted=sessionStorage.getItem('vocaldive-pending-report');
        const current=location.hash.match(/^#yjs:([0-9a-f-]{36})/)?.[1];
        if(wanted) {
          try {
            const report=await openCloudProject(wanted,setProgress);
            sessionStorage.removeItem('vocaldive-pending-report');
            history.replaceState(null,'',`#yjs:${report.id}`);
          } catch(error) {
            if(!(error instanceof CloudError)||![403,404].includes(error.status))throw error;
            saveWorkspaceIntent({kind:'connect',repository:wanted});
            sessionStorage.removeItem('vocaldive-pending-report');
            history.replaceState(null,'',location.pathname+location.search);
          }
        } else if(current) {
          // Verify cloud permission before exposing any cached report content.
          const fullName=repositoryName(current);
          if(fullName)await openCloudProject(fullName,setProgress);else if(!isLocalWorkspace(current))history.replaceState(null,'','#');
        }
        setState('ready');
      }catch(error){if(localFlow.current)return;if(error instanceof ReportSetupError)setSetupError(error);setMessage(error instanceof Error?error.message:t('Could not open the cloud workspace'));setState('error');}
    })();
  },[t]);
  if(import.meta.env.VITE_LAB_OFFLINE==='1')return <Suspense fallback={<p>Loading…</p>}><App/></Suspense>;
  if(state==='view'&&invitation)return <Suspense fallback={<p>{t('Opening your workspace…')}</p>}><SharedView token={invitation.token}/></Suspense>;
  if(state==='invite'&&invitation)return <InvitePage {...invitation} onJoined={repo=>{forgetShare();consumeGithubReturn();location.hash=`#report:${repo}`;location.reload();}}/>;
  if(state==='ready')return <Suspense fallback={<p>{t('Opening your workspace…')}</p>}><App/></Suspense>;
  if(state==='login')return <WorkspaceChrome login>
    <header className='az-page-header az-landing-header'><span className='az-breadcrumb'>{t('LaTeX workspace')}</span><div className='az-header-actions'><GitHubPermissionHelp/><a className='az-button' href={configured?`${LAB_API}/auth/start`:undefined}>{t('Sign in')}</a></div></header>
    <main className='az-start-layout'>
      {message&&<p className='az-error' role='alert'>{t(message)}</p>}
      <StartReport onPrepared={async()=>{localFlow.current=true;try{const draft=await activeReportDraft();if(!draft)return;startOpenMeasurement(draft.template?'template':'upload');setState('loading');const id=await createLocalWorkspace(draft,setProgress);history.replaceState(null,'',`#yjs:${id}`);setState('ready');}catch(error){setMessage((error as Error).message);setState('login');}}}/>
      <div className='az-login-help'><GitHubPermissionHelp/></div>
    </main>
  </WorkspaceChrome>;
  return <WorkspaceChrome login>
    <header className='az-page-header'><div><span className='az-breadcrumb'>Aztex / {t('Workspace')}</span><h1>{t('Sign in')}</h1></div><span className='az-private'><WorkspaceIcon name='lock'/>{t('Private reports')}</span></header>
    <main className='az-login-content'>
      <section className='az-login-panel'>
        <span className='az-login-symbol'><WorkspaceIcon name='report'/></span>
        <h2>{t('Sign in to Aztex')}</h2>
        <p>{t('Use GitHub to store private reports and manage collaborator access.')}</p>
        <ol className='az-steps'><li className='is-current'><span>1</span>{t('GitHub sign-in')}</li><li><span>2</span>{t('Choose or create report')}</li><li><span>3</span>{t('Open editor')}</li></ol>
        {state==='loading'?progress?<ReportOpeningProgress repository={sessionStorage.getItem('vocaldive-pending-report')||t('Opening report')} progress={progress}/>:<p className='az-loading' role='status'><span className='az-spinner'/>{t('Opening your workspace…')}</p>:<>
          {setupError?<ReportSetupFailure error={setupError} onRetry={()=>location.reload()}/>:message&&<div className='az-error' role='alert'>{t(message)}</div>}
          {state==='error'&&!setupError&&<button className='az-button' onClick={()=>location.reload()}>{t('Try again')}</button>}
          <p className='az-fine-print'>{t('After GitHub authorization, you will return here to choose or create a report.')}</p>
        </>}
      </section>
      <div className='az-login-facts'><span><WorkspaceIcon name='lock'/>{t('Private on your GitHub')}</span><span>{t('Live browser collaboration')}</span><span>{t('Compilation on this device')}</span></div>
    </main>
  </WorkspaceChrome>;
}
