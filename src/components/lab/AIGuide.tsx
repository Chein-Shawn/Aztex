import {useState} from 'react';
import {useTranslation} from 'react-i18next';
import Modal from '../common/Modal';
export default function AIGuide(){
  const {t}=useTranslation(),[open,setOpen]=useState(false);
  return <><button className='az-rail-link' onClick={()=>setOpen(true)}>{t('AI tools')}</button><Modal isOpen={open} onClose={()=>setOpen(false)} title={t('AI tools')} size='medium'>
    <ol className='az-ai-steps'><li><strong>{t('Sign in to your official Codex app or CLI')}</strong><p>{t('Aztex uses your ChatGPT subscription through a local connection tool. Subscription limits still apply.')}</p></li><li><strong>{t('Connect from the editor')}</strong><p>{t('Open Local AI tools, start the downloaded helper, paste its temporary pairing token and check the connection.')}</p></li><li><strong>{t('Request, review, apply')}</strong><p>{t('Compiler errors and source text are sent to your Codex. Review each proposed edit before applying it; Aztex recompiles after approval.')}</p></li></ol>
    <p><a href={`${__BASE_PATH__}/downloads/aztex-local-ai.mjs`} download>{t('Download the local helper')}</a> · <a href={`${__BASE_PATH__}/downloads/LOCAL-AI.md`} target='_blank' rel='noreferrer'>{t('Setup instructions')}</a></p>
    <p className='az-fine-print'>{t('Claude Code can edit a downloaded local project. Import the edited files back into Aztex and review differences. Direct browser pairing currently supports Codex.')}</p>
  </Modal></>;
}
