import {useId,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import Popover from '../common/Popover';

export default function GitHubPermissionHelp(){
  const {t}=useTranslation();
  const [open,setOpen]=useState(false);
  const anchor=useRef<HTMLButtonElement>(null),id=useId();
  const close=()=>{setOpen(false);anchor.current?.focus();};
  return <>
    <button ref={anchor} type='button' className='az-permission-help' onClick={()=>setOpen(value=>!value)} aria-haspopup='dialog' aria-expanded={open} aria-controls={open?id:undefined}>
      <svg width='15' height='15' viewBox='0 0 20 20' fill='none' stroke='currentColor' strokeWidth='1.5' aria-hidden='true'><circle cx='10' cy='10' r='8'/><path d='M10 9v5 M10 5.5v1'/></svg>
      {t('Why these permissions?')}
    </button>
    <Popover anchor={anchor} open={open} onClose={close} className='az-permission-popover' spacing={8} clampHeight>
      <div className='az-permissions az-permissions-dialog' id={id} role='dialog' aria-label={t('GitHub permissions')}>
        <header><strong>{t('GitHub permissions')}</strong><button type='button' autoFocus onClick={close} aria-label={t('Close')}>×</button></header>
        <dl>
          <div><dt>{t('Verify your GitHub identity')}</dt><dd>{t('Sign in and display your GitHub account.')}</dd></div>
          <div><dt>{t('Know which resources you can access')}</dt><dd>{t('List authorized reports and check collaborator access.')}</dd></div>
          <div><dt>{t('Act on your behalf')}</dt><dd>{t('Read reports and commit Git backups.')}</dd></div>
          <div><dt>{t('Repository creation')}</dt><dd>{t('Create a private repository for a new report or version copy. Approve this during GitHub setup; existing installations may need a permission update.')}</dd></div>
        </dl>
        <p><strong>{t('Access is the intersection of your permissions and the app’s permissions.')}</strong></p>
        <p>{t('If you own private repositories A and B but authorize only B for Aztex, signing in does not give Aztex access to A’s private contents.')}</p>
      </div>
    </Popover>
  </>;
}
