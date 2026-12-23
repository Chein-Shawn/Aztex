// Gets a reader from "no AI" to a working free Gemini key.
//
// A web page may not draw on Google's page, so the steps go in a small window
// that floats above it. Browsers without such a window show the same steps here.
import '../../styles/gemini-setup.css';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {createPortal} from 'react-dom';
import {useTranslation} from 'react-i18next';
import {connectGemini,GEMINI_KEY_PAGE,plausibleGeminiKey} from './aiProviders/gemini';

interface FloatingApi {requestWindow(options:{width:number;height:number}):Promise<Window>;}
const floating=():FloatingApi|undefined=>(window as any).documentPictureInPicture;

function openPage(from:Window){from.open(GEMINI_KEY_PAGE,'_blank','noopener,noreferrer');}

export default function GeminiSetup({onConnected}:{onConnected?():void}) {
  const {t}=useTranslation();
  const [value,setValue]=useState(''),[remember,setRemember]=useState(true),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const [small,setSmall]=useState<Window>();
  const control=useRef<AbortController|undefined>(undefined),smallRef=useRef<Window|undefined>(undefined);
  useEffect(()=>()=>{control.current?.abort();smallRef.current?.close();},[]);

  async function openGuide() {
    try {
      const opened=await floating()!.requestWindow({width:380,height:560});
      for(const node of document.querySelectorAll('link[rel=stylesheet],style')){const copy=node.cloneNode(true) as HTMLElement;if(node instanceof HTMLLinkElement)copy.setAttribute('href',node.href);opened.document.head.append(copy);}
      for(const {name,value} of document.documentElement.attributes)opened.document.documentElement.setAttribute(name,value);
      opened.document.title=t('Get a free Gemini key');opened.document.body.className='az-gemini-window';if((document.documentElement.dataset.themeMode||document.documentElement.dataset.theme)==='dark')opened.document.body.dataset.dark='';
      opened.addEventListener('pagehide',()=>{smallRef.current=undefined;setSmall(undefined);},{once:true});
      smallRef.current=opened;setSmall(opened);setMessage('');
    }catch{setMessage(t('The small window could not open. Follow the steps here instead.'));}
  }
  async function connect(key=value) {
    if(busy||!key.trim())return;
    control.current=new AbortController();const {signal}=control.current;
    setBusy(true);setMessage(t('Connecting…'));
    try {
      await connectGemini(key,{remember,signal,onWaiting:()=>setMessage(t('Google is still activating this new key. This can take a minute.'))});
      setValue('');setMessage(t('Gemini is connected.'));
      window.focus();smallRef.current?.close();
      onConnected?.();
    }catch(error){if(!signal.aborted)setMessage(t((error as Error).message));}
    finally{if(!signal.aborted)setBusy(false);}
  }
  const submit=(event:FormEvent)=>{event.preventDefault();void connect();};

  const steps=(inside?:Window)=><div className='az-gemini-steps'>
    <p>{t('Free. You must be 18 or older. Use a personal Google account; school accounts are often blocked.')}</p>
    <ol>
      <li><strong>{t('Sign in and accept the terms.')}</strong>
        <button type='button' className={`button${!value&&(inside||!floating())?' primary':''}`} onClick={()=>openPage(inside||window)}>{t('Go to Google')}</button></li>
      <li><strong>{t('Copy the key.')}</strong><span>{t('It is a long line of letters. If there is none, choose “Create API key”.')}</span></li>
      <li><strong>{t('Paste it here.')}</strong>
        <form onSubmit={submit}>
          <input type='password' autoComplete='off' spellCheck={false} aria-label={t('Gemini key')} placeholder={t('Paste the key')} value={value} disabled={busy} onChange={event=>setValue(event.target.value)}
            onPaste={event=>{const pasted=event.clipboardData.getData('text');if(plausibleGeminiKey(pasted)){event.preventDefault();setValue(pasted);void connect(pasted);}}}/>
          <button type='submit' className={`button${value?' primary':''}`} disabled={busy||!value.trim()}>{t(busy?'Connecting…':'Connect')}</button>
        </form>
        <label className='az-check'><input type='checkbox' checked={remember} disabled={busy} onChange={event=>setRemember(event.target.checked)}/>{t('Remember on this device')}</label>
        <span>{t('Untick this on a shared computer. The key stays in this browser and is sent only to Google.')}</span></li>
    </ol>
    {message&&<p role='status' className='az-ai-message'>{message}</p>}
    <p className='az-fine-print'>{t('When you ask for help, the related source goes to Google. Google may use free-tier content to improve its products.')}</p>
  </div>;

  if(small)return <><div className='az-gemini-away'><p>{t('Continue in the small window. It stays above Google’s page.')}</p><button type='button' className='button' onClick={()=>small.close()}>{t('Show the steps here')}</button></div>{createPortal(<main><h1>{t('Get a free Gemini key')}</h1>{steps(small)}</main>,small.document.body)}</>;
  return <section className='az-gemini-setup'><h3>{t('Connect Gemini')}</h3>
    {floating()&&<button type='button' className='button primary az-gemini-guide' disabled={busy} onClick={()=>void openGuide()}>{t('Open the step-by-step window')}</button>}
    {steps()}
  </section>;
}
