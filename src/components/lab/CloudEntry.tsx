import {lazy,Suspense,useEffect,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import i18next from '@/i18n';
import {authService} from '../../services/AuthService';
import {LAB_API,cloudJSON,cloudRuntime,CloudError,repositoryName} from './cloudRuntime';
import {enablePeerRepositories} from './peerRepository';
import {openCloudProject} from './cloudProjects';
import '../../styles/vocaldive-lab.css';

const App=lazy(()=>import('../../App'));
export default function CloudEntry() {
  const {t}=useTranslation();
  const [state,setState]=useState<'loading'|'login'|'ready'|'error'>('loading');
  const [message,setMessage]=useState('');
  const [configured,setConfigured]=useState(false);
  const started=useRef(false);
  useEffect(()=>{
    if(started.current)return;started.current=true;
    void (async()=>{
      await i18next.changeLanguage(localStorage.getItem('vocaldive-language')||'zh-Hant');
      const join=location.hash.match(/^#report:([\w.-]+\/[\w.-]+)$/)?.[1];
      if(join)sessionStorage.setItem('vocaldive-pending-report',join);
      try {
        const health=await cloudJSON('/health');setConfigured(health.configured);
        if(!health.configured){setMessage(t('GitHub sign-in is being configured. Please return later.'));setState('login');return;}
        if(health.mode!=='peer')throw new Error('This deployment does not support browser-owned report storage.');
        enablePeerRepositories();
        let user;
        try{user=await cloudJSON('/me');}catch(error){if(error instanceof CloudError&&error.status===401){setState('login');return;}throw error;}
        cloudRuntime.user=user;
        await authService.cacheGithubIdentity(user);
        const wanted=sessionStorage.getItem('vocaldive-pending-report');
        const current=location.hash.match(/^#yjs:([0-9a-f-]{36})/)?.[1];
        if(wanted) {
          const report=await openCloudProject(wanted);
          sessionStorage.removeItem('vocaldive-pending-report');
          history.replaceState(null,'',`#yjs:${report.id}`);
        } else if(current) {
          // Verify cloud permission before exposing any cached report content.
          const fullName=repositoryName(current);
          if(fullName)await openCloudProject(fullName);else history.replaceState(null,'','#');
        }
        setState('ready');
      }catch(error){setMessage(error instanceof Error?error.message:t('Could not open the cloud workspace'));setState('error');}
    })();
  },[t]);
  if(import.meta.env.VITE_LAB_OFFLINE==='1')return <Suspense fallback={<p>Loading…</p>}><App/></Suspense>;
  if(state==='ready')return <Suspense fallback={<p>{t('Opening your workspace…')}</p>}><App/></Suspense>;
  return <main className='lab-cloud-welcome'>
    <a className='lab-brand' href='https://www.vocaldive.com/'>VocalDive <span>Lab</span></a>
    <h1>{t('Write your report. Together.')}</h1>
    <p>{t('Private GitHub reports, live collaboration, and LaTeX compilation on your own computer.')}</p>
    <section className='lab-cloud-card'>
      {state==='loading'?<p role='status'>{t('Opening your workspace…')}</p>:<>
        {message&&<p role='alert'>{t(message)}</p>}
        {state==='login'&&<a className={`button primary ${!configured?'disabled':''}`} aria-disabled={!configured} href={configured?`${LAB_API}/auth/start`:undefined}>{t('Continue with GitHub')}</a>}
        {state==='error'&&<button className='button' onClick={()=>location.reload()}>{t('Try again')}</button>}
        <p>{t('You choose which private report repositories the app can access. Your GitHub password never goes to VocalDive.')}</p>
      </>}
    </section>
    <p>{t('Report text travels between collaborators’ browsers. Files and version history go directly to your private GitHub repository.')}</p>
    <a href='./source.zip'>{t('Source Code')}</a>
  </main>;
}
