import {useState} from 'react';
import {useTranslation} from 'react-i18next';
import {LAB_API} from './cloudRuntime';
import {WorkspaceIcon} from './WorkspaceChrome';
import {joinShare,rememberShare,type ShareInfo} from './shareLinks';
import '../../styles/share.css';
export default function InvitePage({token,info,login,failure,onJoined}:{token:string;info?:ShareInfo;login?:string;failure?:string;onJoined:(repo:string)=>void}){
  const {t}=useTranslation();const [busy,setBusy]=useState(false),[error,setError]=useState(failure||''),[accept,setAccept]=useState<{url:string;repo:string}>();
  async function join(){
    setBusy(true);setError('');
    try{const result=await joinShare(token);if(result.accept)setAccept({url:result.accept,repo:result.repo});else onJoined(result.repo);}catch(e){setError((e as Error).message);}finally{setBusy(false);}
  }
  return <main className='az-invite-page'><article>
    <img src={`${__BASE_PATH__}/aztex-icon-192.png`} alt='Aztex' width='44' height='44'/>
    {info?<>
      <p className='az-invite-from'>{t('{{name}} invites you to edit',{name:info.inviter})}</p><h1>{info.title}</h1>
      {accept?<><p>{t('One more step: accept the invitation on GitHub, then come back here.')}</p><a className='az-button' href={accept.url} target='_blank' rel='noreferrer'><WorkspaceIcon name='github'/>{t('Accept on GitHub')}</a><button className='az-button az-primary' onClick={()=>onJoined(accept.repo)}>{t('I accepted it, open the report')}</button></>
      :login?<button className='az-button az-primary' disabled={busy} onClick={()=>void join()}>{busy?<><span className='az-spinner'/>{t('Joining…')}</>:t('Join as {{login}} and start editing',{login})}</button>
      :<a className='az-button az-primary' href={`${LAB_API}/auth/start`} onClick={()=>rememberShare(token)}><WorkspaceIcon name='github'/>{t('Sign in with GitHub to edit')}</a>}
      <small>{t('You can read and edit the whole report. This link works until {{time}}.',{time:new Date(info.expires).toLocaleString()})}</small>
    </>:<h1>{t('This link cannot be opened')}</h1>}
    {error&&<p className='az-error' role='alert'>{t(error)}</p>}
    <a className='az-invite-home' href={`${__BASE_PATH__}/`}>{t('Go to Aztex')}</a>
  </article></main>;
}
