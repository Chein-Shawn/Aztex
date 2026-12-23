import {useEffect,useState} from 'react';
import {useTranslation} from 'react-i18next';
import Modal from '../common/Modal';
import GeminiSetup from './GeminiSetup';
import {forgetGeminiKey,geminiKey,subscribeGemini} from './aiProviders/gemini';
export default function AIGuide(){
  const {t}=useTranslation(),[open,setOpen]=useState(false),[connected,setConnected]=useState(()=>Boolean(geminiKey()));
  useEffect(()=>subscribeGemini(()=>setConnected(Boolean(geminiKey()))),[]);
  return <><button className='az-rail-link' onClick={()=>setOpen(true)}>{t('AI tools')}</button><Modal isOpen={open} onClose={()=>setOpen(false)} title={t('AI tools')} size='medium'>
    {connected?<section className='az-gemini-setup'><h3>{t('Gemini is connected.')}</h3><p>{t('When a report does not compile, press “Fix the error”. Compare the change, then apply it.')}</p><button type='button' className='button' onClick={()=>forgetGeminiKey()}>{t('Remove the Gemini key')}</button></section>:<GeminiSetup/>}
  </Modal></>;
}
