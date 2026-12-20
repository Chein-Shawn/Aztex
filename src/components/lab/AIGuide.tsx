import {useState} from 'react';
import {useTranslation} from 'react-i18next';
import Modal from '../common/Modal';
import MacAISetup from './MacAISetup';
export default function AIGuide(){
  const {t}=useTranslation(),[open,setOpen]=useState(false);
  return <><button className='az-rail-link' onClick={()=>setOpen(true)}>{t('AI tools')}</button><Modal isOpen={open} onClose={()=>setOpen(false)} title={t('AI tools')} size='medium'>
    <p>{t('Connect ChatGPT, Gemini, Claude, your own API or Ollama. Availability and limits come from your account or device; Aztex does not provide inference quota.')}</p><MacAISetup/>
    <p>{t('Choose Local AI tools in the editor. Selected source and compiler errors go to the provider you choose; review suggested edits before applying them. Aztex recompiles after approval.')}</p>
    <p><a href={`${__BASE_PATH__}/downloads/aztex-local-ai.mjs`} download>{t('Download the local helper')}</a> · <a href={`${__BASE_PATH__}/downloads/LOCAL-AI.md`} target='_blank' rel='noreferrer'>{t('Setup instructions')}</a></p>
    <p className='az-fine-print'>{t('ChatGPT uses the official Codex login. Gemini and Claude use their installed official tools or your own API. A free chat account does not automatically grant CLI or API access. Current provider eligibility applies.')}</p>
  </Modal></>;
}
