import {useState} from 'react';
import {useTranslation} from 'react-i18next';
import {downloadMacAISetup} from './localAIConnection';
export default function MacAISetup({project,provider='codex'}:{project?:string;provider?:string}){
  const {t}=useTranslation(),[busy,setBusy]=useState(false),[error,setError]=useState('');
  return <div className='az-ai-setup'>
    <button className='az-button az-primary' disabled={busy} onClick={()=>{setBusy(true);void downloadMacAISetup(project,provider).catch(e=>setError(e.message)).finally(()=>setBusy(false));}}>{t(busy?'Preparing Mac setup…':'Download Mac assistant')}</button>
    <ol className='az-ai-steps'><li>{t('Open the downloaded ZIP, then open Start-Aztex.command.')}</li><li>{t(provider==='codex'?'The assistant finds or prepares Node.js and official Codex for your Mac. No administrator password is needed.':'The assistant prepares Node.js. For Gemini or Claude, install the official tool and sign in once; API connections need your own key.')}</li><li>{t(provider==='codex'?'Return to Aztex automatically. Allow the browser’s local-network connection, then sign in to ChatGPT if prompted.':'Return to Aztex and allow the local connection. Use your selected tool’s login or your own API key.')}</li></ol>
    <p className='az-fine-print'>{t('Keep the assistant window open while using AI. Source changes still require your review.')}</p>
    <details><summary>{t('If macOS blocks the downloaded assistant')}</summary><p>{t('macOS may require approval in System Settings → Privacy & Security. Review the download before allowing it. Aztex does not disable system security settings.')}</p><a href='https://support.apple.com/guide/mac-help/mh40616/mac' target='_blank' rel='noreferrer'>{t('Apple opening instructions')}</a></details>
    {error&&<p className='az-error' role='alert'>{t(error)}</p>}
  </div>;
}
