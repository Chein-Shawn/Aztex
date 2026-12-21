import {connectOpenRouter,disconnectOpenRouter,openRouterAccount,openRouterRepair,subscribeOpenRouter} from './openRouterAI';
import TextDifference from './TextDifference';
import {readWorkspaceText,applyWorkspaceEdits} from './localWorkspace';
import {cloudProject} from './cloudRuntime';
import {useCallback,useEffect,useRef,useState} from 'react';
import MacAISetup from './MacAISetup';
import ShortcutSetup from './ShortcutSetup';
import {AI_ENDPOINT,localAIToken,rememberLocalAI,forgetLocalAI,setLocalAIReady,subscribeLocalAI,localAIRequest} from './localAIConnection';
import {useTranslation} from 'react-i18next';
import {createPortal} from 'react-dom';
import {fileStoreService} from '../../services/FileStoreService';
import {compileResultService,type CompileOutcome} from '../../services/CompileResultService';
import {proposeQuickFixes} from './latexQuickFix';
import {chromeAIState,chromeAIRepair,prepareChromeAI,type ChromeAIState} from './chromeAI';
import {extensionPresent,extensionRepair,EXTENSION_PROVIDERS,type AttachedPdf} from './extensionAI';
import {describeReportContext,SOURCE_PATTERN,type ReportFile} from './reportContext';
import IconButton from '../common/IconButton';
import {AIAssistIcon} from '../common/Icons';
import {cloudJSON} from './cloudRuntime';
import {cloudText} from './cloudProjects';

interface Edit {path:string;base:string;content:string;current?:string;selected?:boolean;}
const NATIVE=['codex','claude','gemini'];
const PROVIDER_LABELS:Record<string,string>={codex:'ChatGPT（Codex）',gemini:'Gemini',claude:'Claude',deepseek:'DeepSeek',kimi:'Kimi',qwen:'Qwen',ollama:'Ollama'};

export default function LocalAIConnect({id}:{id:string}) {
  const {t}=useTranslation();const [open,setOpen]=useState(false),[token,setToken]=useState(localAIToken),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[paired,setPaired]=useState(false);
  const [provider,setProvider]=useState('codex'),[connection,setConnection]=useState('native'),[apiKey,setApiKey]=useState(''),[model,setModel]=useState(''),[models,setModels]=useState<string[]>([]),[installed,setInstalled]=useState<Record<string,{installed:boolean}>>({});
  const [account,setAccount]=useState('checking'),[selection,setSelection]=useState<{path:string;base:string;from:number;to:number;text:string}>();
  const [prompt,setPrompt]=useState(''),[proposal,setProposal]=useState<{explanation:string;notes?:string;edits:Edit[]}>();
  // A run the reader can abandon. Closing the drawer must always work.
  const abort=useRef<AbortController|undefined>(undefined);
  const [outcome,setOutcome]=useState<CompileOutcome|null>(null);
  const [helper,setHelper]=useState<'checking'|'absent'|'running'>('checking');
  const [chosen,setChosen]=useState(false);
  const [requesting,setRequesting]=useState(false);
  // Chrome's own on-device model: nothing to install, no account, no key.
  const [chrome,setChrome]=useState<ChromeAIState>('missing'),[source,setSource]=useState<'helper'|'chrome'|'extension'|'openrouter'>('helper'),[pickedSource,setPickedSource]=useState(false);
  // The extension drives a chat the reader is already signed in to.
  const [extension,setExtension]=useState(false),[chat,setChat]=useState('deepseek'),[attachPdf,setAttachPdf]=useState(false);
  useEffect(()=>compileResultService.subscribe(setOutcome),[]);
  const dock=document.getElementById('aztex-ai-dock');
  const trigger=useRef<HTMLButtonElement|null>(null);
  const panel=useRef<HTMLElement|null>(null);
  const generation=useRef(0);
  const isMac=/Mac/.test(navigator.platform)&&navigator.maxTouchPoints<2;
  const [settingsOpen,setSettingsOpen]=useState(false);
  const [freeCloud,setFreeCloud]=useState(()=>Boolean(openRouterAccount()));
  const [authorizing,setAuthorizing]=useState(false);
  useEffect(()=>subscribeOpenRouter(()=>setFreeCloud(Boolean(openRouterAccount()))),[]);
  useEffect(()=>{if(!open)return;const previous=document.activeElement;requestAnimationFrame(()=>panel.current?.querySelector<HTMLButtonElement>('[data-ai-close]')?.focus());return()=>{requestAnimationFrame(()=>{if(previous instanceof HTMLElement&&previous.isConnected&&previous.getClientRects().length)previous.focus();else trigger.current?.focus();});};},[open]);
  // A request in flight is no reason to trap the reader in the drawer: abandon
  // it and close. Nothing has been written to the report at this point.
  const close=useCallback(()=>{generation.current++;abort.current?.abort();abort.current=undefined;setBusy(false);setRequesting(false);setAuthorizing(false);setOpen(false);},[]);
  useEffect(()=>()=>{generation.current++;abort.current?.abort();},[]);
  useEffect(()=>{
    if(!open)return;
    const key=(event:KeyboardEvent)=>{if(event.key==='Escape'){if(document.querySelector('.modal-overlay')||Array.from(document.querySelectorAll('.popover-panel')).some(element=>element.getClientRects().length))return;event.stopPropagation();close();}};
    document.addEventListener('keydown',key);
    return ()=>document.removeEventListener('keydown',key);
  },[open,close]);
  useEffect(()=>{const reset=()=>setOutcome(null);document.addEventListener('aztex-compile-start',reset);return()=>document.removeEventListener('aztex-compile-start',reset);},[]);
  async function local(path:string,body?:unknown){return localAIRequest(path,token,body,path==='/repair'?abort.current?.signal:undefined);}
  const readText=(path:string)=>cloudProject(id)?cloudText(path,id):readWorkspaceText(id,path);
  useEffect(()=>subscribeLocalAI(()=>{const incoming=localAIToken();if(incoming!==token){setToken(incoming);setPaired(false);if(incoming)setOpen(true);}}),[token]);
  useEffect(()=>{
    const handle=(event:Event)=>{const detail=(event as CustomEvent).detail;if(detail?.projectId!==id)return;setSettingsOpen(Boolean(detail.setup));setSelection(detail.setup?undefined:detail);setPrompt('');setProposal(undefined);setOpen(true);};
    document.addEventListener('aztex-ai-selection',handle);return()=>document.removeEventListener('aztex-ai-selection',handle);
  },[id]);
  useEffect(()=>{
    const handle=(event:Event)=>{const detail=(event as CustomEvent).detail;setSettingsOpen(false);setSelection(undefined);setProposal(undefined);setMessage('');if(detail?.message)setPrompt(String(detail.message).slice(0,2000));setOpen(true);};
    document.addEventListener('aztex-ai-fix-error',handle);return()=>document.removeEventListener('aztex-ai-fix-error',handle);
  },[]);
  // A failed compile offers its mechanical repairs straight away, before any setup.
  useEffect(()=>{
    if(!open||selection||proposal||busy)return;
    const log=outcome?.log;
    if(!log||outcome.status===0)return;
    void quickFix(log);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[open,outcome]);
  // Presence check without a pairing token, so an unpaired page can offer one click instead of setup steps.
  useEffect(()=>{
    if(!open||paired)return;let active=true;
    const probe=()=>{void fetch(`${AI_ENDPOINT}/status`,{cache:'no-store',signal:AbortSignal.timeout(4000)}).then(r=>r.ok?r.json():null).then(value=>{if(active)setHelper(value?.running?'running':'absent');}).catch(()=>{if(active)setHelper('absent');});};
    probe();const timer=setInterval(probe,5000);return()=>{active=false;clearInterval(timer);};
  },[open,paired]);
  useEffect(()=>{
    if(token.length<20){setPaired(false);setLocalAIReady(false);return;}
    let active=true;
    const check=async()=>{try{
      await localAIRequest('/health',token);
      const tools=await localAIRequest('/providers',token);
      const codex=tools.codex?.installed?await localAIRequest('/account',token).catch(()=>({state:'unavailable'})):{state:'unavailable'};
      if(!active)return;
      setInstalled(tools);setPaired(true);
      // Pick the official tool that is already signed in, so the usual case needs no choice.
      const best=codex.state==='ready'?'codex':tools.claude?.installed?'claude':tools.gemini?.installed?'gemini':'codex';
      const current=chosen?provider:best;
      if(!chosen&&current!==provider){setProvider(current);setConnection('native');}
      setAccount(current==='codex'?(codex.state||'unavailable'):tools[current]?.installed?'ready':'unavailable');
    }catch{if(active){setPaired(false);setAccount('unavailable');setLocalAIReady(false);}}};
    void check();const timer=open?setInterval(()=>{if(!document.hidden)void check();},15000):undefined;const focus=()=>void check();window.addEventListener('focus',focus);return()=>{active=false;clearInterval(timer);window.removeEventListener('focus',focus);};
  },[token,open,provider,chosen]);
  useEffect(()=>{if(!open)return;let active=true;
    void chromeAIState().then(state=>{if(active)setChrome(state);});
    void extensionPresent().then(found=>{if(active)setExtension(found);});
    return()=>{active=false;};},[open]);
  const chromeUsable=chrome==='available'||chrome==='downloadable'||chrome==='downloading';
  // Prefer whatever needs no setup: the extension's chat account, then the
  // browser's own model, and only then a paired assistant on this Mac.
  useEffect(()=>{if(pickedSource)return;setSource(freeCloud?'openrouter':chromeUsable?'chrome':extension?'extension':'helper');},[freeCloud,chromeUsable,extension,pickedSource]);
  const onChrome=source==='chrome'&&chromeUsable,onExtension=source==='extension'&&extension;
  const onOpenRouter=source==='openrouter'&&freeCloud;
  const external=onChrome||onExtension||onOpenRouter;
  const usable=external||(paired&&(connection==='api'?Boolean(model&&(provider==='ollama'||apiKey.trim())):account==='ready'));
  const failed=Boolean(outcome&&outcome.status!==0);
  useEffect(()=>{setLocalAIReady(usable);},[usable]);
  // Chrome's built-in model takes text only, and the API and native-CLI paths
  // have nowhere to put a file, so the offer appears only where it is honoured.
  const pdfBytes=outcome?.pdf;
  const canAttachPdf=Boolean(pdfBytes?.length)&&(onExtension||(paired&&!onChrome&&connection==='native'&&provider==='codex'));
  useEffect(()=>{if(!canAttachPdf)setAttachPdf(false);},[canAttachPdf]);
  function attachedPdf():AttachedPdf|undefined {
    if(!attachPdf||!canAttachPdf||!pdfBytes)return undefined;
    let binary='';
    for(let index=0;index<pdfBytes.length;index+=0x8000)binary+=String.fromCharCode(...pdfBytes.subarray(index,index+0x8000));
    return {name:'compiled-output.pdf',base64:btoa(binary)};
  }
  async function reportSources(){
    const files=await fileStoreService.getAllFiles(false,false,false);
    const visible=files.filter(f=>f.type==='file'&&!/(^|\/)\./.test(f.path)&&!/(^|\/)AGENTS\.md$/i.test(f.path));
    const sources=[];
    for(const file of visible.filter(f=>(!selection||f.path.replace(/^\//,'')===selection.path.replace(/^\//,''))&&SOURCE_PATTERN.test(f.path)))
      sources.push({path:file.path.replace(/^\//,''),content:await readText(file.path)});
    // The inventory lists every file, including the images and figures whose
    // bytes are not sent: a \includegraphics target that is absent only looks
    // absent next to the list of what is actually there.
    const inventory:ReportFile[]=visible.map(file=>({path:file.path,size:(file as {size?:number}).size,mimetype:(file as {mimetype?:string}).mimetype}));
    return {sources,context:describeReportContext(outcome,inventory,sources.map(file=>file.path))};
  }
  // Mechanical repairs first: no account, no download, no network, every browser.
  async function quickFix(log:string){
    const runId=generation.current;
    try {
      const {fixes,edits}=proposeQuickFixes(log,(await reportSources()).sources);
      if(!edits.length)return false;
      const prepared=[];
      for(const edit of edits)prepared.push({...edit,current:await readText(`/${edit.path}`).catch(()=>edit.base),selected:true});
      if(runId!==generation.current)return false;
      setProposal({explanation:`${t('Fixed without AI:')} ${fixes.map(f=>f.reason).join('；')}`,edits:prepared});
      return true;
    }catch{return false;}
  }
  // The browser's own model: the report never leaves this machine.
  async function runChrome() {
    const runId=++generation.current;
    setRequesting(true);
    abort.current=new AbortController();
    setBusy(true);setMessage(t(chrome==='available'?'Asking the model built into this browser. Nothing leaves this device.':'Downloading the model into this browser once. Nothing leaves this device.'));
    const prepared=prepareChromeAI(abort.current.signal,fraction=>setMessage(t('Preparing browser AI: {{percent}}%',{percent:Math.round(fraction*100)})));
    void prepared.catch(()=>{});
    let consumed=false;
    const signal=abort.current.signal;
    try {
      const {sources,context}=await reportSources();
      if(runId!==generation.current)return;
      if(selection&&sources[0]?.content!==selection.base)throw new Error('The selected text changed. Select it again before asking AI.');
      const request=selection?`Change only this text in ${selection.path}, and nothing around it: ${JSON.stringify(selection.text)}. ${prompt}`:prompt;
      consumed=true;
      const result=await chromeAIRepair({prepared,files:sources,log:(outcome?.log||'').slice(-40000),request,context,signal,onReady:()=>{if(runId===generation.current)setMessage(t('Asking the model built into this browser. Nothing leaves this device.'));},onDownload:fraction=>setMessage(t('Downloading the model into this browser: {{percent}}%',{percent:Math.round(fraction*100)}))});
      if(runId!==generation.current)return;
      setChrome('available');
      if(selection&&result.edits.some(edit=>edit.path!==selection.path.replace(/^\//,'')||!edit.content.startsWith(selection.base.slice(0,selection.from))||!edit.content.endsWith(selection.base.slice(selection.to))))throw new Error('AI changed text outside your selection. Request a new proposal.');
      const edits=[];
      for(const edit of result.edits)edits.push({...edit,current:await readText(`/${edit.path}`).catch(()=>edit.base),selected:true});
      if(runId!==generation.current)return;
      if(!edits.length&&!result.notes) {
        setMessage(result.explanation||t('The built-in model did not propose a change. Your own AI tool can handle harder errors.'));
        return;
      }
      setProposal({explanation:result.explanation||t('Suggested by the model built into this browser.'),notes:result.notes,edits});
      setMessage(result.rejected.length?t('Some suggestions were discarded because they did not match the file.'):'');
    }catch(e){if(runId===generation.current)setMessage(t((e as Error).message));}finally{if(!consumed)void prepared.then(session=>session.destroy?.()).catch(()=>{});if(runId===generation.current){setBusy(false);setRequesting(false);}}
  }
  // The chat tab the reader is already signed in to, driven by the extension.
  async function runExtension() {
    const runId=++generation.current;
    setRequesting(true);
    setBusy(true);setMessage(t('Asking {{provider}} in the tab you are signed in to. Watch that tab if it asks you anything.',{provider:EXTENSION_PROVIDERS[chat]}));
    try {
      const {sources,context}=await reportSources();
      if(runId!==generation.current)return;
      if(selection&&sources[0]?.content!==selection.base)throw new Error('The selected text changed. Select it again before asking AI.');
      const request=selection?`Change only this text in ${selection.path}, and nothing around it: ${JSON.stringify(selection.text)}. ${prompt}`:prompt;
      const result=await extensionRepair(chat,sources,(outcome?.log||'').slice(-40000),request,attachedPdf(),context);
      if(runId!==generation.current)return;
      const edits=[];
      for(const edit of result.edits)edits.push({...edit,current:await readText(`/${edit.path}`).catch(()=>edit.base),selected:true});
      if(runId!==generation.current)return;
      if(!edits.length&&!result.notes){setMessage(result.explanation||t('{{provider}} did not propose a change.',{provider:EXTENSION_PROVIDERS[chat]}));return;}
      setProposal({explanation:result.explanation||t('Suggested by {{provider}}.',{provider:EXTENSION_PROVIDERS[chat]}),notes:result.notes,edits});
      setMessage(result.rejected.length?t('Some suggestions were discarded because they did not match the file.'):'');
    }catch(e){if(runId===generation.current)setMessage((e as Error).message);}finally{if(runId===generation.current){setBusy(false);setRequesting(false);}}
  }
  async function signInFreeCloud(){
    const runId=++generation.current;abort.current=new AbortController();setAuthorizing(true);setBusy(true);setMessage(t('Finish signing in and allow Aztex in the new window. Your report stays open.'));
    try{await connectOpenRouter(abort.current.signal);if(runId!==generation.current)return;setPickedSource(true);setSource('openrouter');setFreeCloud(true);setSettingsOpen(false);setMessage(t('Free cloud AI is connected. You can now ask it to fix the report.'));}
    catch(error){if(runId===generation.current)setMessage(t((error as Error).message));}
    finally{if(runId===generation.current){setAuthorizing(false);setBusy(false);}}
  }
  async function runFreeCloud(){
    const runId=++generation.current;abort.current=new AbortController();setRequesting(true);setBusy(true);setMessage(t('Asking free cloud AI…'));
    try{
      const {sources,context}=await reportSources();if(runId!==generation.current)return;
      if(selection&&sources[0]?.content!==selection.base)throw new Error('The selected text changed. Select it again before asking AI.');
      const request=selection?`Modify only this text in ${selection.path}: ${JSON.stringify(selection.text)}. ${prompt}`:prompt;
      const result=await openRouterRepair({files:sources,log:(outcome?.log||'').slice(-40000),request,context,signal:abort.current.signal});
      if(runId!==generation.current)return;
      if(selection&&result.edits.some(edit=>!edit.content.startsWith(selection.base.slice(0,selection.from))||!edit.content.endsWith(selection.base.slice(selection.to))))throw new Error('AI changed text outside your selection. Request a new proposal.');
      const edits=[];for(const edit of result.edits)edits.push({...edit,current:await readText(`/${edit.path}`).catch(()=>edit.base),selected:true});
      if(runId!==generation.current)return;
      if(!edits.length&&!result.notes){setMessage(result.explanation||t('The AI service returned no suggested changes. Try again.'));return;}
      setSettingsOpen(false);setProposal({...result,edits});setMessage(result.rejected.length?t('Some suggestions were discarded because they did not match the file.'):'');
    }catch(error){if(runId===generation.current)setMessage(t((error as Error).message));}
    finally{if(runId===generation.current){setRequesting(false);setBusy(false);}}
  }
  async function run() {
    if(onOpenRouter)return runFreeCloud();
    if(onExtension)return runExtension();
    if(onChrome)return runChrome();
    const runId=++generation.current;
    setRequesting(true);
    abort.current=new AbortController();
    setBusy(true);setMessage(t('Preparing suggested edits with your AI tool. Shared files are not changed yet.'));
    try {
      if(cloudProject(id))await cloudJSON(`/projects/${id}/status`);await local('/health');
      const {sources,context}=await reportSources();
      if(runId!==generation.current)return;
      if(selection&&sources[0]?.content!==selection.base)throw new Error('The selected text changed. Select it again before asking AI.');
      const instruction=selection?`Modify only the selected text in ${selection.path} between offsets ${selection.from} and ${selection.to}. Keep everything before and after it unchanged. Selected text: ${JSON.stringify(selection.text)}. User request: ${prompt}`:prompt;
      const result=await local('/repair',{provider,connection,apiKey:connection==='api'?apiKey:undefined,model,files:sources,prompt:instruction||t('Repair the LaTeX compilation errors and explain your changes. Preserve the report data and conclusions.'),log:(outcome?.log||'').slice(-200000),pdf:attachedPdf(),context});
      if(runId!==generation.current)return;
      if(selection&&result.edits.some((edit:any)=>!edit.content.startsWith(selection.base.slice(0,selection.from))||!edit.content.endsWith(selection.base.slice(selection.to))))throw new Error('AI changed text outside your selection. Request a new proposal.');
      const edits=[];
      for(const edit of result.edits)edits.push({...edit,current:await readText(edit.path),selected:true});
      setProposal({...result,edits});setMessage(edits.length||result.notes?'':t('AI did not propose any file changes.'));
    }catch(e){if(runId===generation.current)setMessage((e as Error).message);}finally{if(runId===generation.current){setBusy(false);setRequesting(false);}}
  }
  async function apply(){
    if(!proposal)return;setBusy(true);
    try {
      const edits=proposal.edits.filter(e=>e.selected).map(e=>({path:e.path,base:e.current!,content:e.content}));
      if(cloudProject(id))await cloudJSON(`/projects/${id}/patch`,{edits});else await applyWorkspaceEdits(id,edits);
      setMessage(t('Reviewed edits applied. Recompiling to check the result…'));setProposal(undefined);
      document.dispatchEvent(new CustomEvent('trigger-compile',{detail:{queue:true}}));
      setOpen(false);
    }catch(e){
      setMessage((e as Error).message);
      const edits=[];for(const edit of proposal.edits)edits.push({...edit,current:await readText(edit.path),selected:false});setProposal({...proposal,edits});
    }finally{setBusy(false);}
  }

  const alternative=['codex','claude','gemini'].find(name=>name!==provider&&installed[name]?.installed);
  const blocked=/用量已達上限|usage limit|rateLimit|限速/i.test(message);
  const statusLine=!paired
    ? helper==='running'
      ? t('The local assistant is running. Allow this report to connect.')
      : helper==='absent'
        ? t('Connect your AI tool below.')
        : t('Checking available connections…')
    // Never claim a tool is connected while it cannot actually run a request.
    : usable
      ? t('Connected · {{provider}}',{provider:PROVIDER_LABELS[provider]||provider})
      : connection==='api'
        ? t('Add your API key and choose a model under Advanced.')
        : provider!=='codex'
          ? t('{{provider}} is not installed on this computer. Choose another tool under Advanced.',{provider:PROVIDER_LABELS[provider]||provider})
          : account==='signed-out'
            ? t('Connected. Sign in with ChatGPT to continue.')
            : account==='api-key'
              ? t('Codex is using an API key. Sign in with ChatGPT to use your subscription.')
              : installed.codex?.installed===false&&!alternative
                ? t('No signed-in AI tool found. Choose a connection under Advanced.')
                : t('The assistant needs attention. Restart it from Start-Aztex.command.');

  return <><button ref={trigger} type='button' className={`button az-ai-trigger${failed?' primary':''}`} aria-label={t(failed?'Fix compilation with AI':'AI assistance')} title={t('AI assistance')} aria-expanded={open} onClick={()=>{if(open)close();else{setMessage('');setOpen(true);}}}><AIAssistIcon/><span>{t(failed?'Fix compilation with AI':'AI assistance')}</span></button>
  {open&&createPortal(<>
  {!dock&&<div className='az-ai-scrim' onClick={close} aria-hidden='true'/>}
  <aside ref={panel} className={`az-ai-panel${dock?' is-docked':''}`} role='dialog' aria-modal='false' aria-label={t('AI assistance')}>
    <header><div><h2>{t('AI assistance')}</h2><p>{t(proposal?'Review changes':'Describe, review, apply')}</p></div><button data-ai-close type='button' aria-label={t('Close')} onClick={close}>×</button></header>
    <nav className='az-ai-tabs' aria-label={t('AI panel')}><button type='button' aria-pressed={!settingsOpen} onClick={()=>setSettingsOpen(false)}>{t(proposal?'Review changes':'AI edits')}</button><button type='button' aria-pressed={settingsOpen} onClick={()=>setSettingsOpen(true)}>{t('AI service')}</button></nav>
    <div className='az-ai-panel-body'>
    <div className='az-ai-connections' hidden={!settingsOpen&&(usable||Boolean(proposal))}>
    <div className='az-ai-choice-grid'>
      <section className='az-ai-choice'><h3>{t('Free cloud AI')}</h3><p>{t('Sign in to OpenRouter and allow Aztex. No installer or key to copy.')}</p><p className='az-fine-print'>{t('Free models only. Source and errors are sent to OpenRouter and its model provider when you ask for a change.')}</p>
      {freeCloud?<><button className='button primary' disabled={busy} onClick={()=>{setPickedSource(true);setSource('openrouter');setSettingsOpen(false);}}>{t('Use free cloud AI')}</button><button className='button' disabled={busy} onClick={()=>{disconnectOpenRouter();setPickedSource(false);}}>{t('Disconnect')}</button><a href='https://openrouter.ai/settings/keys' target='_blank' rel='noreferrer'>{t('Revoke access on OpenRouter')}</a></>:<button className='button primary' disabled={busy} onClick={()=>void signInFreeCloud()}>{t(authorizing?'Waiting for permission…':'Sign in and connect')}</button>}</section>
      <section className='az-ai-choice'><h3>{t('Browser AI')}</h3><p>{t(chromeUsable?'No account or helper. The model runs on this device.':'Built-in AI is not available in this browser. Use free cloud AI instead.')}</p>{chromeUsable&&<><p className='az-fine-print'>{t(chrome==='available'?'Ready to use. Your report stays on this device.':'First use downloads the model in your browser. No installer to open.')}</p><button className='button' disabled={busy} onClick={()=>{setPickedSource(true);setSource('chrome');setSettingsOpen(false);}}>{t('Use browser AI')}</button></>}</section>
    </div>
    {extension&&<section className='az-ai-choice'><h3>{t('Your connected chat account')}</h3><label>{t('AI service')}<select value={chat} disabled={busy} onChange={event=>setChat(event.target.value)}>{Object.entries(EXTENSION_PROVIDERS).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><button className='button' disabled={busy} onClick={()=>{setPickedSource(true);setSource('extension');setSettingsOpen(false);}}>{t('Use connected chat')}</button></section>}
    <details className='az-ai-advanced'><summary>{t('Use a local AI tool')}</summary>
      <p className='az-fine-print'>{t('Optional: connect an official AI tool already on your computer. First-time setup is required for this route.')}</p>
      <p role='status'>{statusLine}</p>
      {paired?<button className='button' disabled={busy} onClick={()=>{setPickedSource(true);setSource('helper');setSettingsOpen(false);}}>{t('Use local tool')}</button>:helper==='running'?<a className='az-button' href={`${AI_ENDPOINT}/connect?project=${encodeURIComponent(id)}`} target='_blank' rel='noreferrer'>{t('Allow this report to use the assistant')}</a>:isMac?<details><summary>{t('Set up the Mac connection')}</summary><MacAISetup project={id} provider={provider}/><ShortcutSetup/></details>:<a href={`${__BASE_PATH__}/downloads/LOCAL-AI.md`} target='_blank' rel='noreferrer'>{t('Setup instructions')}</a>}
      {paired&&provider==='codex'&&account!=='ready'&&<button className='button' disabled={busy} onClick={()=>{void local('/login',{}).then(()=>setMessage(t('Finish signing in on the official OpenAI page. Aztex checks automatically.'))).catch(e=>setMessage(e.message));}}>{t('Sign in with ChatGPT')}</button>}
    {!proposal&&<details className='az-ai-advanced'><summary>{t('Advanced')}</summary>
      <label>{t('AI service')}<select value={provider} onChange={e=>{const value=e.target.value;setChosen(true);setProvider(value);setConnection(NATIVE.includes(value)?'native':'api');setApiKey('');setModel('');setModels([]);setMessage('');}}>{Object.entries(PROVIDER_LABELS).map(([value,label])=><option key={value} value={value}>{value==='ollama'?t('Ollama (local models)'):label}</option>)}</select></label>
      {['gemini','claude'].includes(provider)&&<label>{t('Connection')}<select value={connection} onChange={e=>setConnection(e.target.value)}><option value='native'>{t('Official local tool · Reuse your login')}</option><option value='api'>{t('Your API key · Provider billing / free quota')}</option></select></label>}
      {provider!=='codex'&&connection==='native'&&<p>{installed[provider]?.installed?t('Official tool found. Its existing login is reused.'):t('Official tool not found. Install it and sign in once, then return to Aztex.')} <a href={provider==='claude'?'https://code.claude.com/docs/en/setup':'https://geminicli.com/docs/get-started/'} target='_blank' rel='noreferrer'>{t('Official setup')}</a></p>}
      {connection==='api'&&<section className='az-ai-setup'>
        <p>{provider==='ollama'?t('Uses Ollama on this computer. Install a model and start Ollama first.'):t('Uses your own API quota. A chat subscription does not include API access. Keys stay in page memory.')}</p>
        {provider!=='ollama'&&<label>{t('Your API key')}<input type='password' autoComplete='off' value={apiKey} onChange={e=>setApiKey(e.target.value)}/></label>}
        <button className='az-button' disabled={!paired||busy||(provider!=='ollama'&&!apiKey.trim())} onClick={()=>{setBusy(true);void local('/models',{provider,apiKey}).then(result=>{setModels(result.models);setModel(result.models[0]||'');}).catch(e=>setMessage(e.message)).finally(()=>setBusy(false));}}>{t('Load available models')}</button>
        <label>{t('Model')}<input list='aztex-ai-models' value={model} onChange={e=>setModel(e.target.value)} placeholder={t('Load models or enter a model ID')}/><datalist id='aztex-ai-models'>{models.map(m=><option key={m} value={m}/>)}</datalist></label>
      </section>}
      <label>{t('Temporary pairing code')}<input type='password' autoComplete='off' value={token} onChange={e=>{setToken(e.target.value);rememberLocalAI(e.target.value);}} disabled={busy}/></label>
      <p><a href={`${__BASE_PATH__}/downloads/aztex-local-ai.mjs`} download>{t('Download the local helper')}</a> · <a href={`${__BASE_PATH__}/downloads/LOCAL-AI.md`} target='_blank' rel='noreferrer'>{t('Setup instructions')}</a> · {t('Other systems need Node.js 20 or later.')}</p>
      {paired&&<button className='az-button' disabled={busy} onClick={()=>{forgetLocalAI();setToken('');setApiKey('');setProposal(undefined);setPaired(false);}}>{t('Disconnect this assistant')}</button>}
    </details>}
    </details>
    </div>
    <div className='az-ai-assistant' hidden={settingsOpen||!usable&&!proposal}>
    {!proposal&&<div className='az-ai-overview'><span className={usable?'is-ready':''}>{t(onOpenRouter?'Free cloud AI':onChrome?'Browser AI':onExtension?'Your connected chat account':usable?'Ready to help':'Connect an AI tool to continue')}</span><button className='button' type='button' onClick={()=>setSettingsOpen(true)}>{t(usable?'Change connection':'Choose AI connection')}</button></div>}
    {selection&&<div className='az-option-card'><div><strong>{t('Selected text')}: {selection.path}</strong><pre>{selection.text.slice(0,2000)}</pre><button className='az-button' onClick={()=>setSelection(undefined)}>{t('Use the whole report instead')}</button></div></div>}

    {!proposal&&canAttachPdf&&<label className='az-ai-attach'><input type='checkbox' checked={attachPdf} disabled={busy} onChange={event=>setAttachPdf(event.target.checked)}/>{t('Attach the compiled PDF ({{size}} KB)',{size:Math.round((pdfBytes?.length||0)/1024)})}</label>}
    {!proposal&&(paired||external)&&<><label>{t('Requested changes')}<textarea rows={3} value={prompt} onChange={e=>setPrompt(e.target.value)} placeholder={t(failed&&!selection?'Leave empty to repair the compilation errors.':'Describe the change you want.')} disabled={busy}/></label>
    <button className='button primary' disabled={busy||!usable||Boolean(selection&&!prompt.trim())} onClick={()=>void run()}>{busy?t('Preparing suggested edits…'):t(failed&&!selection&&!prompt.trim()?'Fix compilation with AI':'Ask AI for suggested edits')}</button></>}

    {blocked&&alternative&&<button className='az-button az-primary' disabled={busy} onClick={()=>{setChosen(true);setProvider(alternative);setConnection('native');setMessage('');}}>{t('Use {{provider}} instead',{provider:PROVIDER_LABELS[alternative]})}</button>}

    {proposal&&<><p>{proposal.explanation}</p>
    {proposal.notes&&<section className='az-ai-notes'><h3>{t('What you need to do yourself')}</h3>{proposal.notes.split(/\n{2,}/).map((paragraph,index)=><p key={index}>{paragraph}</p>)}</section>}
    {!proposal.edits.length&&<p className='az-fine-print'>{t('No automatic change was proposed for this.')}</p>}{proposal.edits.map((edit,index)=><section className='lab-review-file' key={edit.path}>
      <h3>{edit.path}</h3>
      {edit.current!==edit.base&&<p role='alert'>{t('A collaborator changed this file while AI was working. Check the result below before applying.')}</p>}
      <TextDifference before={edit.current??edit.base} after={edit.content} autoFocus={index===0}/>
      <details className='az-ai-advanced'><summary>{t('Edit the result by hand')}</summary>
        <textarea rows={14} value={edit.content} onChange={e=>setProposal({...proposal,edits:proposal.edits.map((f,i)=>i===index?{...f,content:e.target.value}:f)})}/>
      </details>
      {proposal.edits.length>1&&<label><input type='checkbox' checked={Boolean(edit.selected)} onChange={e=>setProposal({...proposal,edits:proposal.edits.map((f,i)=>i===index?{...f,selected:e.target.checked}:f)})}/>{t('Include this file')}</label>}
    </section>)}
    </>}

    {!proposal&&(paired||external)&&<p className='az-fine-print'>{t(onOpenRouter?'Free models only. Source and errors are sent to OpenRouter and its model provider when you ask for a change.':onExtension?'Your report source and the compiler log are typed into that chat. Review every suggestion before applying it.':onChrome?'The model downloads once, then runs on this device.':'Only report source text and the latest compiler log are sent to your own AI tool. Review every suggestion before applying it.')}</p>}

    </div>
    {message&&<p className='az-ai-message' role='status'>{t(message)}</p>}
    </div>
    {proposal&&!settingsOpen&&<footer className='az-ai-review-actions'><span>{t('{{count}} files selected',{count:proposal.edits.filter(e=>e.selected).length})}</span><div><button className='button' disabled={busy} onClick={()=>{setProposal(undefined);setMessage('');}}>{t('Discard')}</button><button className='button primary' disabled={busy||!proposal.edits.some(e=>e.selected)} onClick={()=>void apply()}>{t('Apply and recompile')}</button></div></footer>}
    {(requesting||authorizing)&&<button className='button az-ai-cancel' onClick={()=>{generation.current++;abort.current?.abort();setBusy(false);setRequesting(false);setAuthorizing(false);setMessage(t(authorizing?'AI sign-in canceled.':'Request canceled. Your files are unchanged.'));}}>{t(authorizing?'Cancel connection':'Cancel request')}</button>}
  </aside></>,dock||document.body)}</>;
}
