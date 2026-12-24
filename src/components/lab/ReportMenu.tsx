import {useRef,useState,type ReactNode} from 'react';
import {useTranslation} from 'react-i18next';
import Popover from '../common/Popover';
import {ChevronDownIcon,EditIcon,ExportIcon,HistoryIcon} from '../common/Icons';
import {peerReport} from './peerRepository';
import ReportHistory from './ReportHistoryPanel';
import {WorkspaceIcon} from './WorkspaceChrome';

export const downloadSourceEvent='aztex-download-source';
/** The report's name; opening it shows everything that concerns the report as a whole. */
export default function ReportMenu({name,cloudId,onRename}:{name:string;/** Set when the report is kept on GitHub. */cloudId?:string;onRename:()=>void}) {
  const {t}=useTranslation(),[open,setOpen]=useState(false),[history,setHistory]=useState(false),anchor=useRef<HTMLButtonElement>(null);
  const item=(icon:ReactNode,label:string,run:()=>void)=><button type='button' role='menuitem' onClick={()=>{setOpen(false);run();}}>{icon}{t(label)}</button>;
  return <>
    <button ref={anchor} type='button' className='az-report-name' aria-haspopup='menu' aria-expanded={open} title={t('Report options')} onClick={()=>setOpen(!open)}><span>{name}</span><ChevronDownIcon/></button>
    <Popover anchor={anchor} open={open} onClose={()=>{setOpen(false);anchor.current?.focus();}} className='az-menu' spacing={6} clampHeight>
      <div role='menu' aria-label={t('Report options')}>
        {item(<EditIcon/>,'Rename report',onRename)}
        {cloudId&&item(<HistoryIcon/>,'Version history',()=>setHistory(true))}
        {item(<ExportIcon/>,'Download source files',()=>document.dispatchEvent(new CustomEvent(downloadSourceEvent)))}
        {cloudId&&<a role='menuitem' href={`https://github.com/${peerReport(cloudId).status().repo.full_name}`} target='_blank' rel='noreferrer' onClick={()=>setOpen(false)}><WorkspaceIcon name='github'/>{t('Open private repository')}</a>}
      </div>
    </Popover>
    {history&&cloudId&&<ReportHistory id={cloudId} onClose={()=>setHistory(false)}/>}
  </>;
}
