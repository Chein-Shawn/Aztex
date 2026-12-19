import {useEffect,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {cloudJSON,cloudRuntime} from './cloudRuntime';
import {openCloudProject} from './cloudProjects';
import AboutAztex from './AboutAztex';
interface Props {onOpenProject:(url:string,name?:string,description?:string,type?:string,group?:string,id?:string)=>void;onLogout:()=>void;}
export default function CloudHome({onOpenProject,onLogout}:Props) {
  const {t}=useTranslation();
  const [repos,setRepos]=useState<{id:number;full_name:string}[]>([]);
  const [name,setName]=useState('');const [busy,setBusy]=useState(false);const [message,setMessage]=useState('');
  async function refresh() {setBusy(true);try{setRepos((await cloudJSON('/repositories')).repositories);setMessage('');}catch(e){setMessage((e as Error).message);}finally{setBusy(false);}}
  useEffect(()=>{void refresh();},[]);
  async function open(fullName:string) {
    setBusy(true);setMessage(t('Preparing files and fonts. The first opening may take a little while.'));
    try{const status=await openCloudProject(fullName.trim());onOpenProject(`yjs:${status.id}`,fullName.split('/')[1],fullName,'latex',undefined,status.id);}catch(e){setMessage((e as Error).message);}finally{setBusy(false);}
  }
  return <main className='lab-cloud-home'>
    <header><a className='lab-brand' href={`${__BASE_PATH__}/`}>Aztex</a><span>@{cloudRuntime.user?.login}</span><AboutAztex/><button className='button' onClick={onLogout}>{t('Sign out')}</button></header>
    <h1>{t('Your shared reports')}</h1>
    <p>{t('Each report uses one private repository. Invite classmates as repository collaborators to write together.')}</p>
    <div className='lab-actions'>
      <a className='button primary' href='https://github.com/new' target='_blank' rel='noreferrer'>{t('Create a private repository')}</a>
      <a className='button' href={`https://github.com/apps/${cloudRuntime.user?.appSlug}/installations/new`} target='_blank' rel='noreferrer'>{t('Choose repositories for Aztex')}</a>
      <button className='button' disabled={busy} onClick={()=>void refresh()}>{t('Refresh list')}</button>
    </div>
    <p className='lab-note'>{t('Create the repository as Private, install the app only on that report repository, then refresh this list. An empty repository starts with the physics report template.')}</p>
    <form onSubmit={e=>{e.preventDefault();void open(name);}} className='lab-actions'>
      <label>{t('Open an invited report')}<input value={name} onChange={e=>setName(e.target.value)} placeholder='owner/report-repository' pattern='[\w.-]+/[\w.-]+' required disabled={busy}/></label>
      <button className='button' disabled={busy}>{t('Open report')}</button>
    </form>
    {message&&<p role={busy?'status':'alert'}>{t(message)}</p>}
    <div className='lab-repo-grid'>{repos.map(repo=><article key={repo.id} className='lab-cloud-card'><span>{t('Private')}</span><h2>{repo.full_name}</h2><button className='button' disabled={busy} onClick={()=>void open(repo.full_name)}>{t('Open report')}</button></article>)}</div>
    {!busy&&!repos.length&&<p>{t('No authorized report repositories yet. Choose a private repository above.')}</p>}
    <p>{t('Changes are pushed live to collaborators. GitHub backups happen automatically; the status bar shows the last successful backup.')}</p>
  </main>;
}
