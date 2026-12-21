import {useEffect,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import Modal from '../common/Modal';
import MacAISetup from './MacAISetup';
import {chromeAIState,type ChromeAIState} from './chromeAI';
import {connectOpenRouter,openRouterAccount,subscribeOpenRouter} from './openRouterAI';
export default function AIGuide(){
  const {t}=useTranslation(),[open,setOpen]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const [connected,setConnected]=useState(()=>Boolean(openRouterAccount())),[browser,setBrowser]=useState<ChromeAIState>('missing');
  const abort=useRef<AbortController|undefined>(undefined),generation=useRef(0);
  const isMac=/Mac/.test(navigator.platform)&&navigator.maxTouchPoints<2;
  const close=()=>{generation.current++;abort.current?.abort();setBusy(false);setOpen(false);};
  useEffect(()=>subscribeOpenRouter(()=>setConnected(Boolean(openRouterAccount()))),[]);
  useEffect(()=>()=>{generation.current++;abort.current?.abort();},[]);
  useEffect(()=>{if(!open)return;setConnected(Boolean(openRouterAccount()));let active=true;void chromeAIState().then(state=>{if(active)setBrowser(state);});return()=>{active=false;};},[open]);
  async function connect(){
    const run=++generation.current;abort.current=new AbortController();setBusy(true);setMessage(t('Finish signing in and allow Aztex in the new window. Your report stays open.'));
    try{await connectOpenRouter(abort.current.signal);if(run===generation.current){setConnected(true);setMessage(t('Open a report, then choose AI assistance to request a change.'));}}
    catch(error){if(run===generation.current)setMessage(t((error as Error).message));}
    finally{if(run===generation.current)setBusy(false);}
  }
  return <><button className='az-rail-link' onClick={()=>{setMessage('');setOpen(true);}}>{t('AI tools')}</button><Modal isOpen={open} onClose={close} title={t('AI tools')} size='medium'>
    <p>{t('Open a report, then choose AI assistance to request a change.')}</p>
    <div className='az-ai-choice-grid'>
      <section className='az-ai-choice'><h3>{t('Free cloud AI')}</h3><p>{t('Sign in to OpenRouter and allow Aztex. No installer or key to copy.')}</p>
        {connected?<strong>{t('Free cloud AI is connected.')}</strong>:<button className='button primary' disabled={busy} onClick={()=>void connect()}>{t(busy?'Waiting for permission…':'Sign in and connect')}</button>}
        <p className='az-fine-print'>{t('Free models only. Source and errors are sent to OpenRouter and its model provider when you ask for a change.')}</p>
      </section>
      <section className='az-ai-choice'><h3>{t('Browser AI')}</h3><p>{t(['available','downloadable','downloading'].includes(browser)?'No account or helper. The model runs on this device.':'Built-in AI is not available in this browser. Use free cloud AI instead.')}</p>{['available','downloadable','downloading'].includes(browser)&&<p className='az-fine-print'>{t(browser==='available'?'Ready to use. Your report stays on this device.':'First use downloads the model in your browser. No installer to open.')}</p>}</section>
    </div>
    <p>{t('AI suggests changes. Review the difference, then apply and recompile.')}</p>
    <details className='az-ai-advanced'><summary>{t('Use a local AI tool')}</summary><p>{t('Optional: connect an official AI tool already on your computer. First-time setup is required for this route.')}</p>
      {isMac&&<MacAISetup/>}<p><a href={`${__BASE_PATH__}/downloads/LOCAL-AI.md`} target='_blank' rel='noreferrer'>{t('Setup instructions')}</a></p>
    </details>
    {message&&<p role='status'>{message}</p>}{busy&&<button className='button' onClick={()=>{generation.current++;abort.current?.abort();setBusy(false);setMessage(t('AI sign-in canceled.'));}}>{t('Cancel connection')}</button>}
  </Modal></>;
}
