import StartReport from './StartReport';
import {activeReportDraft,clearReportDraft,seedDraft,type ReportDraft} from './reportDraft';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {cloudJSON,cloudRuntime,LAB_API} from './cloudRuntime';
import {openCloudProject} from './cloudProjects';
import {createReportRepository,listReportRepositories,listSelectableRepositories,reportTitle,repositoryCapabilities,type RepositoryCapabilities,type WorkspaceRepository} from './repositoryService';
import {pauseWorkspaceIntent,saveWorkspaceIntent,readWorkspaceIntent,clearWorkspaceIntent,consumeGithubReturn,githubInstallationUrl,safeRepository} from './workspaceFlow';
import WorkspaceChrome,{WorkspaceIcon} from './WorkspaceChrome';
import HomeDesk,{ReportCards} from './HomeDesk';
import {useReportPages} from './homePages';
import {localWorkspaces} from './localWorkspaceIndex';
import Modal from '../common/Modal';
import GitHubPermissionHelp from './GitHubPermissionHelp';
import DemoClip from './DemoClip';
import ReportOpeningProgress from './ReportOpeningProgress';
import ReportSetupFailure from './ReportSetupFailure';
import {OpeningCancelled,ReportSetupError,type ReportProgress} from './reportProgress';
interface Props {onOpenProject:(url:string,name?:string,description?:string,type?:string,group?:string,id?:string)=>void;onLogout:()=>void;}
const recentKey=()=>`aztex-recent:${cloudRuntime.user?.id}`;
const recentReports=():Record<string,number>=>{try{return JSON.parse(localStorage.getItem(recentKey())||'{}');}catch{return {};}};

// A draft that only exists here opens without the GitHub session, like after a reload.
const openLocal=(id:string)=>{history.replaceState(null,'',`#yjs:${id}`);location.reload();};

export default function CloudHome({onOpenProject,onLogout}:Props){
  const {t}=useTranslation();
  const [repos,setRepos]=useState<WorkspaceRepository[]>([]),[selectable,setSelectable]=useState<WorkspaceRepository[]>([]);
  const [loading,setLoading]=useState(true),[failed,setFailed]=useState(false),[opening,setOpening]=useState(''),[creating,setCreating]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [dialog,setDialog]=useState<'create'|'connect'|null>(null),[title,setTitle]=useState(''),[repository,setRepository]=useState(''),[selectionSearch,setSelectionSearch]=useState('');
  const [search,setSearch]=useState(''),[sort,setSort]=useState('opened');
  const [capability,setCapability]=useState<RepositoryCapabilities|null>(null),[permissionError,setPermissionError]=useState(false);
  const [installationCount,setInstallationCount]=useState(0);
  const [progress,setProgress]=useState<ReportProgress>();
  const [setupFailure,setSetupFailure]=useState<{repository:WorkspaceRepository|string;error:Error;source?:ReportDraft}>();
  const [draft,setDraft]=useState<ReportDraft>();
  const restored=useRef(false),busy=loading||creating||Boolean(opening);

  const cancel=useRef<AbortController>(undefined);
  async function open(repo:WorkspaceRepository|string,source?:ReportDraft,takeover=false){
    const fullName=typeof repo==='string'?repo:repo.full_name;
    const opener=new AbortController();cancel.current=opener;
    setOpening(fullName);setError('');setNotice('');setSetupFailure(undefined);setProgress({stage:'verify'});
    try{
      const status=await openCloudProject(fullName,setProgress,source?(id,progress)=>seedDraft(source,id,progress):undefined,source?.id,{signal:opener.signal,takeover});
      localStorage.setItem(recentKey(),JSON.stringify({...recentReports(),[fullName]:Date.now()}));
      clearWorkspaceIntent();if(source){try{await clearReportDraft();}catch{}setDraft(undefined);}
      onOpenProject(`yjs:${status.id}`,typeof repo==='string'?fullName.split('/')[1]:reportTitle(repo),fullName,'latex',undefined,status.id);
    }catch(error){
      pauseWorkspaceIntent();
      if(error instanceof OpeningCancelled)setNotice(source?'Opening cancelled. Your files are still here, and the new repository stays in your GitHub account.':'Opening cancelled.');
      else if(error instanceof ReportSetupError&&error.reason==='empty'){
        // Offer to fill the empty repository; whatever goes in is chosen here.
        saveWorkspaceIntent({kind:'create',title:typeof repo==='string'?fullName.split('/')[1]:reportTitle(repo),createdRepository:fullName,paused:true});
        setNotice('This repository has no report yet. Choose a template or upload your files.');setDialog('create');
      }else setSetupFailure({repository:repo,error:error as Error,source});
    }finally{setOpening('');}
  }
  const refresh=useCallback(async()=>{
    setLoading(true);
    try{
      const [catalog,cap]=await Promise.all([listReportRepositories(),repositoryCapabilities(cloudRuntime.user!.appSlug).catch(()=>null)]);
      setRepos(catalog.repositories);setFailed(false);setInstallationCount(catalog.installationCount);setCapability(cap);
      if(!restored.current){
        restored.current=true;const returned=consumeGithubReturn(),intent=readWorkspaceIntent(),source=await activeReportDraft();setDraft(source);
        if(returned)setNotice('GitHub access updated. Continue with your report below.');
        const waiting=Boolean(intent&&!intent.paused);
        if(waiting&&intent?.createdRepository){const found=catalog.repositories.find(r=>r.full_name===intent.createdRepository);if(found){void open(found,source);return;}}
        if(waiting&&intent?.kind==='connect'&&intent.repository){const found=catalog.repositories.find(r=>r.full_name===intent.repository);if(found){void open(found,source);return;}setDialog('connect');setRepository(intent.repository);return;}
        // Only a sign-in or a choice made just now continues by itself.
        if(source&&(returned||waiting)){const name=intent?.title||source.name;setDialog('create');setTitle(name);if(cap?.canCreate){void create(source,name,catalog.installationCount);return;}}
        if(intent&&waiting){setDialog(intent.kind);setTitle(intent.title||source?.name||'');setRepository(intent.repository||'');}
      }
    }catch(error){setFailed(true);setError((error as Error).message);}finally{setLoading(false);}
  },[]);
  useEffect(()=>{void refresh();const focus=()=>void refresh();window.addEventListener('focus',focus);return()=>window.removeEventListener('focus',focus);},[refresh]);
  // Invitations are accepted here, so nobody has to go to GitHub to join a report.
  const [invitations,setInvitations]=useState<{id:number;full_name:string;inviter:string}[]>([]),[joining,setJoining]=useState(0);
  const loadInvitations=useCallback(()=>{void cloudJSON('/invitations').then(result=>setInvitations(result.invitations||[])).catch(()=>setInvitations([]));},[]);
  useEffect(()=>{loadInvitations();const focus=()=>loadInvitations();window.addEventListener('focus',focus);return()=>window.removeEventListener('focus',focus);},[loadInvitations]);
  const acceptInvitation=useCallback(async(invitation:{id:number;full_name:string})=>{
    setJoining(invitation.id);setError('');
    try{await cloudJSON(`/invitations/${invitation.id}`,{});setInvitations(list=>list.filter(entry=>entry.id!==invitation.id));await refresh();setNotice(t('You joined {{name}}. You can open it now.',{name:invitation.full_name}));}
    catch(e){setError((e as Error).message||'Could not accept the invitation.');}
    finally{setJoining(0);}
  },[refresh,t]);
  useEffect(()=>{if(dialog!=='connect')return;let active=true;void listSelectableRepositories().then(repos=>{if(active)setSelectable(repos);}).catch(()=>{if(active)setSelectable(repos);});return()=>{active=false;};},[dialog]);
  function authorize(kind:'create'|'connect'){
    saveWorkspaceIntent({kind,title,repository});
    location.assign(githubInstallationUrl(cloudRuntime.user!.appSlug));
  }
  async function create(source=draft,reportName=title,installations=installationCount){
    if(!reportName.trim()||creating)return;
    if(!installations){saveWorkspaceIntent({kind:'create',title:reportName});location.assign(githubInstallationUrl(cloudRuntime.user!.appSlug));return;}
    setCreating(true);setError('');setPermissionError(false);
    const pending=readWorkspaceIntent();if(!pending?.createdRepository)saveWorkspaceIntent({kind:'create',title:reportName});
    try{if(pending?.createdRepository){await open(pending.createdRepository,source);return;}const repo=await createReportRepository(reportName,source?.id);saveWorkspaceIntent({kind:'create',title:reportName,createdRepository:repo.full_name});await open(repo,source);}
    catch(error){setPermissionError((error as {status?:number}).status===403);setError((error as Error).message);}finally{setCreating(false);}
  }
  async function connect(){
    try{const name=safeRepository(repository);const found=repos.find(r=>r.full_name.toLowerCase()===name.toLowerCase());if(found){await open(found,draft);return;}setRepository(name);saveWorkspaceIntent({kind:'connect',repository:name});location.assign(githubInstallationUrl(cloudRuntime.user!.appSlug));}
    catch(error){setError((error as Error).message);}
  }
  const recent=recentReports();
  const createdRepository=readWorkspaceIntent()?.createdRepository;
  const opened=(repo:WorkspaceRepository)=>recent[repo.full_name]||0,changed=(repo:WorkspaceRepository)=>Date.parse(repo.pushed_at||repo.updated_at||'')||0;
  const latest=(a:WorkspaceRepository,b:WorkspaceRepository)=>opened(b)-opened(a)||changed(b)-changed(a);
  const displayed=repos.filter(repo=>`${reportTitle(repo)} ${repo.full_name}`.toLowerCase().includes(search.trim().toLowerCase())).sort((a,b)=>sort==='name'?reportTitle(a).localeCompare(reportTitle(b)):sort==='updated'?changed(b)-changed(a):latest(a,b));
  const cards=[...repos].sort(latest).slice(0,4),cardKey=cards.map(repo=>`${repo.full_name} ${reportTitle(repo)}`).join('\n');
  const {ready,pages,page}=useReportPages(cards.map(repo=>repo.full_name),true);
  const items=useMemo(()=>cards.map(repo=>({id:repo.id,title:reportTitle(repo),detail:changed(repo)?t('Updated {{date}}',{date:new Date(changed(repo)).toLocaleDateString()}):t('New'),label:t('Open {{name}}',{name:reportTitle(repo)}),...page(repo.full_name,reportTitle(repo))})),[cardKey,ready,pages,t]);
  const drafts=localWorkspaces(),start=useRef<HTMLDivElement>(null);
  // A choice made on the page is a new report, unless an empty repository is waiting to be filled.
  const prepared=()=>{
    if(dialog!=='create')clearWorkspaceIntent();
    void activeReportDraft().then(source=>{if(!source)return;setDraft(source);setTitle(source.name);setDialog('create');if(capability?.canCreate)void create(source,source.name);});
  };
  const choices=(selectable.length?selectable:repos).filter(repo=>`${reportTitle(repo)} ${repo.full_name}`.toLowerCase().includes(selectionSearch.toLowerCase()));
  return <WorkspaceChrome onLogout={onLogout} onHome={()=>{setDialog(null);setSearch('');document.querySelector('.az-main')?.scrollTo?.({top:0,behavior:'smooth'});}}>
    <main className='az-home'>
      <HomeDesk title={t(repos.length||loading||failed?'Continue writing':'Start your first report')} text={repos.length||loading||failed?undefined:t('Upload your files or choose a template. Each report gets its own private place in your GitHub account.')} actions={<>
        <button className='az-button az-primary' onClick={()=>{setDialog(null);setError('');start.current?.scrollIntoView?.({behavior:'smooth',block:'start'});}}><WorkspaceIcon name='plus'/>{t('New report')}</button>
        <button className='az-button az-quiet' onClick={()=>{setDialog('connect');setError('');}}><WorkspaceIcon name='github'/>{t('Connect an existing project')}</button></>}>
        {repos.length?<ReportCards items={items} busy={busy} moving={ready} onOpen={index=>void open(cards[index])}/>
          :loading?<div className='az-papers' role='status' aria-label={t('Loading your reports…')}>{[0,1,2,3].map(index=><div className='az-paper is-blank' key={index}><span className='az-sheet'><i/></span></div>)}</div>
          :failed?<p>{t('Your reports could not be loaded.')} <button className='az-button az-quiet' onClick={()=>{setError('');void refresh();}}>{t('Try again')}</button></p>
          :<div ref={start}><StartReport look='desk' moving onPrepared={prepared}/></div>}
      </HomeDesk>
      <div className='az-home-section'>
        {notice&&<div className='az-notice' role='status'><WorkspaceIcon name='check'/>{t(notice)}<button aria-label={t('Dismiss')} onClick={()=>setNotice('')}>×</button></div>}
        {error&&!dialog&&<div className='az-error' role='alert'>{t(error)}</div>}
        {setupFailure&&!dialog&&<ReportSetupFailure error={setupFailure.error} onRetry={()=>void open(setupFailure.repository,setupFailure.source)} onTakeover={()=>void open(setupFailure.repository,setupFailure.source,true)}/>}
        {invitations.length>0&&<section className='az-invitations' aria-label={t('Report invitations')}>
          <h2>{t('You were invited to a report')}</h2>
          {invitations.map(invitation=><div className='az-option-card' key={invitation.id}>
            <WorkspaceIcon name='report'/>
            <div><strong>{invitation.full_name}</strong><p>{t('Invited by {{login}}',{login:invitation.inviter})}</p></div>
            <button className='az-button az-primary' disabled={Boolean(joining)} onClick={()=>void acceptInvitation(invitation)}>{t(joining===invitation.id?'Joining…':'Join this report')}</button>
          </div>)}
        </section>}
        {repos.length>0&&<section aria-label={t('Your reports')}>
          <div className='az-list-head'><h2>{t('All reports')}</h2>
            <label className='az-search'><WorkspaceIcon name='search'/><input aria-label={t('Search reports')} placeholder={t('Search reports')} value={search} onChange={e=>setSearch(e.target.value)}/></label>
            <select aria-label={t('Sort reports')} value={sort} onChange={e=>setSort(e.target.value)}><option value='opened'>{t('Recently opened')}</option><option value='updated'>{t('Last updated')}</option><option value='name'>{t('Report name')}</option></select>
            <button className='az-icon-button' aria-label={t('Refresh list')} title={t('Refresh list')} disabled={loading} onClick={()=>void refresh()}><WorkspaceIcon name='refresh'/></button></div>
          {displayed.length?<ul className='az-reports'>{displayed.map(repo=><li key={repo.id}>
            <WorkspaceIcon name='report'/><div><button disabled={busy} onClick={()=>void open(repo)}>{reportTitle(repo)}</button><span>{repo.full_name}</span></div>
            <time>{changed(repo)?new Date(changed(repo)).toLocaleDateString():t('New')}</time>
            <button className='az-button' disabled={busy} onClick={()=>void open(repo)}>{t('Open')}</button></li>)}</ul>
            :<p className='az-nothing'>{t('No matching reports')}</p>}
          <p className='az-home-note'>{t('Report files and version history are stored in your GitHub account.')}</p>
        </section>}
        {drafts.length>0&&<section><div className='az-list-head'><h2>{t('Drafts on this device')}</h2></div>
          <ul className='az-reports'>{drafts.map(item=><li key={item.id}><WorkspaceIcon name='report'/><div><button disabled={busy} onClick={()=>openLocal(item.id)}>{item.name}</button><span>{t('Not backed up to GitHub')}</span></div><time>{new Date(item.created).toLocaleDateString()}</time><button className='az-button' disabled={busy} onClick={()=>openLocal(item.id)}>{t('Open')}</button></li>)}</ul></section>}
        {repos.length>0&&<div className='az-start-section' ref={start}><h2>{t('Start a new report')}</h2><StartReport onPrepared={prepared}/></div>}
      </div>
    </main>
    <Modal isOpen={dialog!==null&&!opening} onClose={()=>{if(!creating){setDialog(null);setError('');clearWorkspaceIntent();}}} title={t(dialog==='create'?'New report':'Connect an existing project')} size='medium'>
      <div className='az-dialog'><ol className='az-steps'><li className='is-done'><span>1</span>{t('GitHub sign-in')}</li><li className='is-current'><span>2</span>{t(dialog==='create'?'Create report':'Choose project')}</li><li><span>3</span>{t('Open editor')}</li></ol>
      {notice&&<p className='az-notice'>{t(notice)}</p>}
      {setupFailure&&<ReportSetupFailure error={setupFailure.error} onRetry={()=>void open(setupFailure.repository,setupFailure.source)} onTakeover={()=>void open(setupFailure.repository,setupFailure.source,true)}/>}
      {dialog==='create'?<div>
        {draft?<>
          <label className='az-field'>{t('Report name')}<input value={title} onChange={e=>setTitle(e.target.value)} maxLength={100} disabled={creating||Boolean(createdRepository)}/></label>
          <div className='az-option-card'><WorkspaceIcon name='report'/><div><strong>{draft.name}</strong><p>{draft.files?t('{{count}} files selected',{count:draft.files.length}):t('Selected template')}</p><small>{t('Only you and invited collaborators can access it.')}</small></div></div>
        </>:<StartReport look='dialog' onPrepared={prepared}/>}
        {capability?.canCreate===false&&<div className='az-notice' role='status'>{t('In-app repository creation has not been enabled by the site administrator yet. You can still connect an existing private project.')}{capability.owner===cloudRuntime.user?.login&&<div><p>{t('Site owner: enable Repository creation as Read and write, save, then approve the installation permission update.')}</p><a href={`https://github.com/settings/apps/${cloudRuntime.user?.appSlug}/permissions`}>{t('Review app creation permission')}</a> · <a href='https://github.com/settings/installations'>{t('Review installation update')}</a></div>}</div>}
        {error&&<div className='az-error' role='alert'>{t(error)}</div>}
        {permissionError&&<button type='button' className='az-button' onClick={()=>authorize('create')}>{t('Review GitHub authorization')}</button>}
        {draft&&!creating&&<button className='az-permission-help' onClick={()=>void clearReportDraft().then(()=>{clearWorkspaceIntent();setDraft(undefined);setTitle('');})}>{t('Change selection')}</button>}
        <div className='az-dialog-actions'><button className='az-button' disabled={creating} onClick={()=>setDialog('connect')}>{t('Use an existing project')}</button>{draft&&<button className='az-button az-primary' disabled={creating||!title.trim()||(capability?.canCreate===false&&!createdRepository)} onClick={()=>void create()}>{t(creating?'Creating report…':createdRepository?'Open created report':'Create private report')}</button>}</div>
      </div>:<div>
        <p className='az-dialog-intro'>{t('Choose a private LaTeX project from your GitHub account.')}</p>
        <label className='az-search az-search-wide'><WorkspaceIcon name='search'/><input aria-label={t('Search GitHub projects')} placeholder={t('Search GitHub projects')} value={selectionSearch} onChange={e=>setSelectionSearch(e.target.value)}/></label>
        <div className='az-repository-picker' role='listbox' aria-label={t('GitHub projects')}>{choices.map(repo=><button role='option' aria-selected={repository===repo.full_name} key={repo.id} onClick={()=>setRepository(repo.full_name)}><WorkspaceIcon name='report'/><div><strong>{reportTitle(repo)}</strong><span>{repo.full_name}</span></div><WorkspaceIcon name={repository===repo.full_name?'check':'lock'}/></button>)}{!choices.length&&<p>{t('No authorized private projects found. Add GitHub access below, then you will return here.')}</p>}</div>
        <details className='az-advanced'><summary>{t('Paste a project link')}</summary><label className='az-field'>{t('GitHub project URL')}<input value={repository} onChange={e=>setRepository(e.target.value)} placeholder='https://github.com/owner/report'/></label></details>
        {error&&<div className='az-error' role='alert'>{t(error)}</div>}
        <div className='az-dialog-actions'><button className='az-button' onClick={()=>authorize('connect')}><WorkspaceIcon name='github'/>{t('Authorize another project')}</button><button className='az-button az-primary' disabled={!repository||busy} onClick={()=>void connect()}>{t('Connect and open')}<WorkspaceIcon name='arrow'/></button></div>
        <p className='az-fine-print'>{t('If GitHub asks for access, confirm the selected private repository. Aztex will resume this step when you return.')}</p>
      </div>}
      <div className='az-dialog-help'><GitHubPermissionHelp/></div>
      </div>
    </Modal>
    <Modal isOpen={Boolean(opening)} onClose={()=>{}} showCloseButton={false} closeOnClickOutside={false} title={t('Opening report')} size='large'>{opening&&<div className='az-opening-with-clip'><ReportOpeningProgress repository={opening} progress={progress} onCancel={()=>cancel.current?.abort(new OpeningCancelled())}/><DemoClip/></div>}</Modal>
  </WorkspaceChrome>;
}
