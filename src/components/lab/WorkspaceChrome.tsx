import type {MouseEvent,ReactNode} from 'react';
import {useTranslation} from 'react-i18next';
import AboutAztex from './AboutAztex';
import ThemeMenu from './ThemeMenu';
import {cloudRuntime} from './cloudRuntime';
export function WorkspaceIcon({name}:{name:'report'|'plus'|'search'|'arrow'|'lock'|'refresh'|'github'|'check'|'menu'|'upload'}){
  const paths={report:'M6 3h9l4 4v14H6z M14 3v5h5 M9 12h7 M9 16h5',plus:'M12 5v14 M5 12h14',search:'M21 21l-5-5 M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',arrow:'M5 12h14 M13 6l6 6-6 6',lock:'M7 10V7a5 5 0 0 1 10 0v3 M5 10h14v11H5z M12 14v3',refresh:'M20 8a8 8 0 1 0 1 6 M20 3v6h-6',github:'M9 19c-5 1-5-3-7-3 M15 22v-4c0-1 .1-2-1-3 4 0 7-2 7-6 0-2-1-3-2-4 0-1 0-2-1-3-2 0-3 1-4 1-2-1-4-1-6 0-1 1-1 2-1 3-1 1-2 2-2 4 0 4 3 6 7 6-1 1-1 2-1 3v4',check:'M5 12l4 4L19 6',upload:'M12 16V4 M7 9l5-5 5 5 M4 16v4h16v-4',menu:'M5 6h14 M5 12h14 M5 18h14'};
  return <svg width='20' height='20' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='1.7' strokeLinecap='round' strokeLinejoin='round' aria-hidden='true'><path d={paths[name]}/></svg>;
}
export default function WorkspaceChrome({children,onLogout,onHome,actions,login=false}:{children:ReactNode;onLogout?:()=>void;/** Already on the reports page: go to its top instead of loading everything again. */onHome?:()=>void;actions?:ReactNode;login?:boolean}){
  const {t}=useTranslation();
  const home=onHome&&((event:MouseEvent)=>{if(event.metaKey||event.ctrlKey||event.shiftKey)return;event.preventDefault();onHome();});
  return <div className='az-workspace'><aside className='az-rail'>
    <a className='az-wordmark' href={`${__BASE_PATH__}/`} onClick={home}><img src={`${__BASE_PATH__}/aztex-icon-192.png`} alt=''/>Aztex</a>
    <div className='az-rail-section'><span className='az-section-label'>{t('Workspace')}</span><a className='az-nav-item' href={`${__BASE_PATH__}/`} onClick={home} aria-current='page'><WorkspaceIcon name='report'/>{t(login?'Home':'Reports')}</a></div>
    <div className='az-rail-bottom'><AboutAztex/><ThemeMenu/>{cloudRuntime.user&&<div className='az-account'><span className='az-avatar'><WorkspaceIcon name='github'/></span><div><strong>{t('GitHub connected')}</strong></div>{onLogout&&<button className='az-text-button' onClick={onLogout}>{t('Sign out')}</button>}</div>}{actions}</div>
  </aside><div className='az-main'>{children}</div></div>;
}
