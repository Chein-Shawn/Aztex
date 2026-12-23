import StartReport from './StartReport';
import {activeReportDraft,clearReportDraft,seedDraft,type ReportDraft} from './reportDraft';
import {useCallback,useEffect,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {cloudJSON,cloudRuntime,LAB_API} from './cloudRuntime';
import {openCloudProject} from './cloudProjects';
import {createReportRepository,listReportRepositories,listSelectableRepositories,reportTitle,repositoryCapabilities,type RepositoryCapabilities,type WorkspaceRepository} from './repositoryService';
import {pauseWorkspaceIntent,saveWorkspaceIntent,readWorkspaceIntent,clearWorkspaceIntent,consumeGithubReturn,githubInstallationUrl,safeRepository} from './workspaceFlow';
import WorkspaceChrome,{WorkspaceIcon} from './WorkspaceChrome';
import Modal from '../common/Modal';
import GitHubPermissionHelp from './GitHubPermissionHelp';
import ReportOpeningProgress from './ReportOpeningProgress';
import ReportSetupFailure from './ReportSetupFailure';
import {OpeningCancelled,ReportSetupError,type ReportProgress} from './reportProgress';
interface Props {onOpenProject:(url:string,name?:string,description?:string,type?:string,group?:string,id?:string)=>void;onLogout:()=>void;}
const recentKey=()=>`aztex-recent:${cloudRuntime.user?.id}`;
const recentReports=():Record<string,number>=>{try{return JSON.parse(localStorage.getItem(recentKey())||'{}');}catch{return {};}};

export default function CloudHome({onOpenProject,onLogout}:Props){
  const {t}=useTranslation();
  const [repos,setRepos]=useState<WorkspaceRepository[]>([]),[selectable,setSelectable]=useState<WorkspaceRepository[]>([]);
  const [loading,setLoading]=useState(true),[opening,setOpening]=useState(''),[creating,setCreating]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [dialog,setDialog]=useState<'create'|'connect'|null>(null),[title,setTitle]=useState(''),[repository,setRepository]=useState(''),[selectionSearch,setSelectionSearch]=useState('');
  const [search,setSearch]=useState(''),[filter,setFilter]=useState<'all'|'recent'>('all'),[sort,setSort]=useState('updated');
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
      setRepos(catalog.repositories);setInstallationCount(catalog.installationCount);setCapability(cap);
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
    }catch(error){setError((error as Error).message);}finally{setLoading(false);}
  },[]);
  useEffect(()=>{void refresh();const focus=()=>void refresh();window.addEventListener('focus',focus);return()=>window.removeEventListener('focus',focus);},[refresh]);
  // Invitations are accepted here, so nobody has to go to GitHub to join a report.
  const [invitations,setInvitations]=useState<{id:number;full_name:string;inviter:string}[]>([]),[joining,setJoining]=useState(0);
  const loadInvitations=useCallback(()=>{void cloudJSON('/invitations').then(result=>setInvitations(result.invitations||[])).catch(()=>setInvitations([]));},[]);
  useEffect(()=>{loadInvitations();const focus=()=>loadInvitations();window.addEventListener('focus',focus);return()=>window.removeEventListener('focus',focus);},[loadInvitations]);
  const acceptInvitation=useCallback(async(invitation:{id:number;full_name:string})=>{
    setJoining(invitation.id);setError('');
    try{await cloudJSON(`/invitations/${invitation.id}`,{});setInvitations(list=>list.filter(entry=>entry.id!==invitation.id));await refresh();setNotice(`已加入 ${invitation.full_name}，可以開啟了。`);}
    catch(e){setError((e as Error).message||'Could not accept the invitation.');}
    finally{setJoining(0);}
  },[refresh]);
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
  const displayed=repos.filter(repo=>(filter==='all'||recent[repo.full_name])&&`${reportTitle(repo)} ${repo.full_name}`.toLowerCase().includes(search.toLowerCase())).sort((a,b)=>sort==='name'?reportTitle(a).localeCompare(reportTitle(b)):filter==='recent'?(recent[b.full_name]||0)-(recent[a.full_name]||0):0);
  const choices=(selectable.length?selectable:repos).filter(repo=>`${reportTitle(repo)} ${repo.full_name}`.toLowerCase().includes(selectionSearch.toLowerCase()));
  return <WorkspaceChrome onLogout={onLogout} onHome={()=>{setDialog(null);setSearch('');setFilter('all');window.scrollTo({top:0,behavior:'smooth'});}}>
    <header className='az-page-header'><div><span className='az-breadcrumb'>Aztex / {t('Workspace')}</span><h1>{t('Reports')}</h1></div><div className='az-header-actions'><button className='az-button' onClick={()=>{setDialog('connect');setError('');}}><WorkspaceIcon name='github'/>{t('Connect an existing project')}</button><button className='az-button az-primary' onClick={()=>{if(!draft)clearWorkspaceIntent();setDialog('create');setError('');}}><WorkspaceIcon name='plus'/>{t('New report')}</button></div></header>
    <div className='az-page-content'>
      {notice&&<div className='az-notice' role='status'><WorkspaceIcon name='check'/>{t(notice)}<button aria-label={t('Dismiss')} onClick={()=>setNotice('')}>×</button></div>}
      {error&&!dialog&&<div className='az-error' role='alert'>{t(error)}</div>}
      {setupFailure&&!dialog&&<ReportSetupFailure error={setupFailure.error} onRetry={()=>void open(setupFailure.repository,setupFailure.source)} onTakeover={()=>void open(setupFailure.repository,setupFailure.source,true)}/>}
      <div className='az-summary'><span><WorkspaceIcon name='report'/>{t('{{count}} linked reports',{count:repos.length})}</span><span><WorkspaceIcon name='lock'/>{t('Private on your GitHub')}</span><span className='az-muted'>{t('Compilation on this device')}</span></div>
      {invitations.length>0&&<section className='az-invitations' aria-label={t('Report invitations')}>
        <h2>{t('You were invited to a report')}</h2>
        {invitations.map(invitation=><div className='az-option-card' key={invitation.id}>
          <WorkspaceIcon name='report'/>
          <div><strong>{invitation.full_name}</strong><p>{t('Invited by {{login}}',{login:invitation.inviter})}</p></div>
          <button className='az-button az-primary' disabled={Boolean(joining)} onClick={()=>void acceptInvitation(invitation)}>{t(joining===invitation.id?'Joining…':'Join this report')}</button>
        </div>)}
      </section>}
      <section className='az-report-panel' aria-label={t('Your reports')}>
        <div className='az-list-toolbar'><div className='az-tabs'><button className={filter==='all'?'is-active':''} onClick={()=>setFilter('all')}>{t('All reports')}</button><button className={filter==='recent'?'is-active':''} onClick={()=>setFilter('recent')}>{t('Recently opened')}</button></div><div className='az-list-tools'><label className='az-search'><WorkspaceIcon name='search'/><input aria-label={t('Search reports')} placeholder={t('Search reports')} value={search} onChange={e=>setSearch(e.target.value)}/></label><select aria-label={t('Sort reports')} value={sort} onChange={e=>setSort(e.target.value)}><option value='updated'>{t('Last updated')}</option><option value='name'>{t('Report name')}</option></select><button className='az-icon-button' aria-label={t('Refresh list')} disabled={loading} onClick={()=>void refresh()}><WorkspaceIcon name='refresh'/></button></div></div>
        {loading&&!repos.length?<div className='az-empty' role='status'><span className='az-spinner'/><p>{t('Loading your reports…')}</p></div>:displayed.length?<div className='az-report-list'>
          <div className='az-report-columns'><span>{t('Report name')}</span><span>{t('Storage')}</span><span>{t('Last updated')}</span><span/></div>
          {displayed.map(repo=><article className='az-report-row' key={repo.id}><div className='az-report-title'><span className='az-file-icon'><WorkspaceIcon name='report'/></span><div><button disabled={busy} onClick={()=>void open(repo)}>{reportTitle(repo)}</button><span>{repo.full_name}</span></div></div><span className='az-private'><WorkspaceIcon name='lock'/>{t('Private')}</span><time>{repo.pushed_at||repo.updated_at?new Date(repo.pushed_at||repo.updated_at!).toLocaleDateString():t('New')}</time><button className='az-button az-open-button' disabled={busy} onClick={()=>void open(repo)}>{t('Open')}<WorkspaceIcon name='arrow'/></button></article>)}
        </div>:<div className='az-empty'><span className='az-empty-icon'><WorkspaceIcon name='report'/></span><h2>{t(search?'No matching reports':'No reports yet')}</h2><p>{t(search?'Try another report name.':'Create a private report, or connect an existing LaTeX project.')}</p>{!search&&<button className='az-button az-primary' onClick={()=>setDialog('create')}><WorkspaceIcon name='plus'/>{t('New report')}</button>}</div>}
      </section>
      <p className='az-storage-note'>{t('Report files and version history are stored in your GitHub account.')}</p>
    </div>
    <Modal isOpen={dialog!==null&&!opening} onClose={()=>{if(!creating){setDialog(null);setError('');clearWorkspaceIntent();}}} title={t(dialog==='create'?'New report':'Connect an existing project')} size='medium'>
      <div className='az-dialog'><ol className='az-steps'><li className='is-done'><span>1</span>{t('GitHub sign-in')}</li><li className='is-current'><span>2</span>{t(dialog==='create'?'Create report':'Choose project')}</li><li><span>3</span>{t('Open editor')}</li></ol>
      {notice&&<p className='az-notice'>{t(notice)}</p>}
      {setupFailure&&<ReportSetupFailure error={setupFailure.error} onRetry={()=>void open(setupFailure.repository,setupFailure.source)} onTakeover={()=>void open(setupFailure.repository,setupFailure.source,true)}/>}
      {dialog==='create'?<div>
        {draft?<>
          <label className='az-field'>{t('Report name')}<input value={title} onChange={e=>setTitle(e.target.value)} maxLength={100} disabled={creating||Boolean(createdRepository)}/></label>
          <div className='az-option-card'><WorkspaceIcon name='report'/><div><strong>{draft.name}</strong><p>{draft.files?t('{{count}} files selected',{count:draft.files.length}):t('Selected template')}</p><small>{t('Only you and invited collaborators can access it.')}</small></div></div>
        </>:<StartReport compact onPrepared={()=>{void activeReportDraft().then(source=>{if(!source)return;setDraft(source);setTitle(source.name);if(capability?.canCreate)void create(source,source.name);});}}/>}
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
    <Modal isOpen={Boolean(opening)} onClose={()=>{}} showCloseButton={false} closeOnClickOutside={false} title={t('Opening report')} size='small'>{opening&&<ReportOpeningProgress repository={opening} progress={progress} onCancel={()=>cancel.current?.abort(new OpeningCancelled())}/>}</Modal>
  </WorkspaceChrome>;
}
