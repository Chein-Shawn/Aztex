import {useMemo,useState,type ReactNode} from 'react';
import {useTranslation} from 'react-i18next';
import WorkspaceChrome,{WorkspaceIcon} from './WorkspaceChrome';
import StartReport from './StartReport';
import HomeDesk,{ReportCards} from './HomeDesk';
import GitHubPermissionHelp from './GitHubPermissionHelp';
import {localWorkspaces} from './localWorkspaceIndex';
import {useReportPages} from './homePages';
import {LAB_API} from './cloudRuntime';

/** The home page before signing in: sign in, go on with a draft, or start a report. */
export default function VisitorHome({signIn,error,children,onPrepared,onOpenDraft}:{/** Address of the GitHub sign-in, when it is available. */signIn?:string;error?:string;children?:ReactNode;onPrepared:()=>void|Promise<void>;onOpenDraft:(id:string)=>void}) {
  const {t}=useTranslation(),[drafts]=useState(()=>localWorkspaces().slice(0,4)),{ready,pages,page}=useReportPages(drafts.map(draft=>draft.id));
  const items=useMemo(()=>drafts.map(draft=>({id:draft.id,title:draft.name,detail:new Date(draft.created).toLocaleDateString(),label:t('Open {{name}}',{name:draft.name}),...page(draft.id,draft.name)})),[drafts,ready,pages,t]);
  return <WorkspaceChrome login actions={signIn&&<a className='az-button az-primary' href={signIn}>{t('Sign in')}</a>}>
    <main className='az-home'>
      <HomeDesk title={t(drafts.length?'Continue writing':'Open a LaTeX report')} text={t(drafts.length?'These drafts are only on this device. Clearing site data removes them.':'Upload your files or choose a template. Start editing without signing in.')}
        actions={signIn&&<div className='az-sign-in'><a className='az-button az-primary' href={signIn}><WorkspaceIcon name='github'/>{t('Sign in with GitHub')}</a><span>{t('For backup, sharing and your reports on every device.')}</span><GitHubPermissionHelp/></div>}>
        {error&&<p className='az-error' role='alert'>{t(error)}</p>}{children}
        {drafts.length?<ReportCards items={items} busy={false} moving={ready} onOpen={index=>onOpenDraft(drafts[index].id)}/>:<StartReport look='desk' moving onPrepared={onPrepared}/>}
      </HomeDesk>
      {drafts.length>0&&<div className='az-home-section'><h2>{t('Start a new report')}</h2><StartReport onPrepared={onPrepared}/></div>}
      <p className='az-home-note'>{t(LAB_API?'Files stay on this device. Connect GitHub when you want backup or collaboration.':'Files stay on this device.')}</p>
    </main>
  </WorkspaceChrome>;
}
