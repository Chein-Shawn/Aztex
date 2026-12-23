// One path from a failed compile to a working PDF: ask, compare, apply.
import {useCallback,useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {useTranslation} from 'react-i18next';
import TextDifference from './TextDifference';
import GeminiSetup from './GeminiSetup';
import {readWorkspaceText,applyWorkspaceEdits} from './localWorkspace';
import {cloudJSON,cloudProject} from './cloudRuntime';
import {cloudText} from './cloudProjects';
import {fileStoreService} from '../../services/FileStoreService';
import {compileResultService,type CompileOutcome} from '../../services/CompileResultService';
import {proposeQuickFixes} from './latexQuickFix';
import {chromeAIState,chromeAIRepair,prepareChromeAI,type ChromeAIState} from './chromeAI';
import {connectOpenRouter,disconnectOpenRouter,openRouterAccount,openRouterRepair,subscribeOpenRouter} from './openRouterAI';
import {forgetGeminiKey,geminiKey,geminiRepair,subscribeGemini,GeminiError} from './aiProviders/gemini';
import {describeReportContext,SOURCE_PATTERN,type ReportFile} from './reportContext';
import WorkspaceMenu from '../common/WorkspaceMenu';
import {AIAssistIcon} from '../common/Icons';
import type {ContractResult} from './aiEditContract';

type Service='gemini'|'chrome'|'openrouter';
interface Edit {path:string;base:string;content:string;current:string;selected:boolean;}
interface Proposal {explanation:string;notes?:string;edits:Edit[];byRule?:boolean;}
interface Selection {path:string;base:string;from:number;to:number;text:string;}
const NAMES:Record<Service,string>={gemini:'Gemini',chrome:'Browser AI',openrouter:'OpenRouter'};
// Google accepts attachments inside the request only up to a limit.
const LARGEST_PDF=12*1024*1024;
const clean=(path:string)=>path.replace(/^\.?\//,'');
const lineAt=(text:string,offset:number)=>text.slice(0,offset).split('\n').length;
const modelName=(id:string)=>id.replace(/^gemini-/,'Gemini ').replace(/-/g,' ');

export default function AIAssistant({id}:{id:string}) {
  const {t}=useTranslation();
  const [open,setOpen]=useState(false),[prompt,setPrompt]=useState(''),[selection,setSelection]=useState<Selection>();
  const [proposal,setProposal]=useState<Proposal>(),[outcome,setOutcome]=useState<CompileOutcome|null>(null);
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[problem,setProblem]=useState(false),[attach,setAttach]=useState(false);
  const [gemini,setGemini]=useState(()=>Boolean(geminiKey())),[router,setRouter]=useState(()=>Boolean(openRouterAccount())),[chrome,setChrome]=useState<ChromeAIState>('missing');
  const [picked,setPicked]=useState<Service>(),[connecting,setConnecting]=useState(false);
  // Closing or starting something else abandons the current request.
  const generation=useRef(0),abort=useRef<AbortController|undefined>(undefined),resume=useRef(false),ruled=useRef<CompileOutcome|null>(null);
  const trigger=useRef<HTMLButtonElement>(null),panel=useRef<HTMLElement>(null);
  const dock=document.getElementById('aztex-ai-dock'),failed=Boolean(outcome&&(outcome.status!==0||outcome.errors));
  const chromeUsable=['available','downloadable','downloading'].includes(chrome);
  const usable:Record<Service,boolean>={gemini,openrouter:router,chrome:chromeUsable};
  const service:Service|undefined=picked&&usable[picked]?picked:gemini?'gemini':router?'openrouter':chrome==='available'?'chrome':undefined;
  const pdf=outcome?.pdf,canAttach=service==='gemini'&&Boolean(pdf?.length)&&pdf!.length<=LARGEST_PDF;

  const stop=useCallback(()=>{generation.current++;abort.current?.abort();abort.current=undefined;setBusy(false);},[]);
  const close=useCallback(()=>{stop();resume.current=false;setConnecting(false);setOpen(false);},[stop]);
  useEffect(()=>()=>{generation.current++;abort.current?.abort();},[]);
  useEffect(()=>compileResultService.subscribe(setOutcome),[]);
  useEffect(()=>subscribeGemini(()=>setGemini(Boolean(geminiKey()))),[]);
  useEffect(()=>subscribeOpenRouter(()=>setRouter(Boolean(openRouterAccount()))),[]);
  useEffect(()=>{if(!open)return;let active=true;void chromeAIState().then(state=>{if(active)setChrome(state);});return()=>{active=false;};},[open]);
  useEffect(()=>{const reset=()=>setOutcome(null);document.addEventListener('aztex-compile-start',reset);return()=>document.removeEventListener('aztex-compile-start',reset);},[]);
  useEffect(()=>{
    if(!open)return;
    const previous=document.activeElement;
    requestAnimationFrame(()=>panel.current?.querySelector<HTMLElement>('[data-ai-close]')?.focus());
    const key=(event:KeyboardEvent)=>{if(event.key!=='Escape'||document.querySelector('.modal-overlay')||Array.from(document.querySelectorAll('.popover-panel')).some(element=>element.getClientRects().length))return;event.stopPropagation();close();};
    document.addEventListener('keydown',key);
    return()=>{document.removeEventListener('keydown',key);requestAnimationFrame(()=>{if(previous instanceof HTMLElement&&previous.isConnected&&previous.getClientRects().length)previous.focus();else trigger.current?.focus();});};
  },[open,close]);
  useEffect(()=>{
    const start=(detail:Partial<Selection>&{message?:string})=>{stop();setProposal(undefined);setMessage('');setProblem(false);setSelection(detail.text?detail as Selection:undefined);setPrompt(detail.message?String(detail.message).slice(0,2000):'');setOpen(true);};
    const selected=(event:Event)=>{const {detail}=event as CustomEvent;if(detail?.projectId===id)start(detail);};
    const error=(event:Event)=>start({message:(event as CustomEvent).detail?.message});
    document.addEventListener('aztex-ai-selection',selected);document.addEventListener('aztex-ai-fix-error',error);
    return()=>{document.removeEventListener('aztex-ai-selection',selected);document.removeEventListener('aztex-ai-fix-error',error);};
  },[id,stop]);

  const readText=(path:string)=>cloudProject(id)?cloudText(path,id):readWorkspaceText(id,path);
  async function readReport() {
    const files=(await fileStoreService.getAllFiles(false,false,false)).filter(file=>file.type==='file'&&!/(^|\/)\./.test(file.path)&&!/(^|\/)AGENTS\.md$/i.test(file.path));
    const sources=[];
    for(const file of files.filter(file=>SOURCE_PATTERN.test(file.path)))sources.push({path:clean(file.path),content:await readText(file.path)});
    // Every file is listed, so a missing figure can be told from a misspelled one.
    const inventory:ReportFile[]=files.map(file=>({path:file.path,size:(file as {size?:number}).size}));
    return {sources,context:describeReportContext(outcome,inventory,sources.map(file=>file.path))};
  }
  const withCurrent=async(edits:{path:string;base:string;content:string}[])=>{
    const result:Edit[]=[];
    for(const edit of edits)result.push({...edit,current:await readText(`/${clean(edit.path)}`).catch(()=>edit.base),selected:true});
    return result;
  };

  // Mistakes with one certain repair need no AI and no account.
  useEffect(()=>{
    if(!open||!failed||!outcome||selection||proposal||busy||connecting||ruled.current===outcome)return;
    ruled.current=outcome;const run=generation.current;
    void (async()=>{try{
      const {fixes,edits}=proposeQuickFixes(outcome.log,(await readReport()).sources);
      if(!edits.length)return;
      const prepared=await withCurrent(edits);
      if(run===generation.current)setProposal({explanation:fixes.map(fix=>fix.reason).join('；'),edits:prepared,byRule:true});
    }catch{/* The reader can still ask AI. */}})();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[open,outcome]);

  async function ask(using=service) {
    if(!using){resume.current=true;setMessage('');setConnecting(true);return;}
    const run=++generation.current,current=()=>run===generation.current;
    abort.current?.abort();abort.current=new AbortController();const {signal}=abort.current;
    setConnecting(false);setProposal(undefined);setProblem(false);setBusy(true);setMessage(t('Reading the report…'));
    const waiting=()=>{if(current())setMessage(t('Asking {{service}}…',{service:t(NAMES[using])}));};
    // Chrome only starts its download right after a click, so ask for it first.
    const session=using==='chrome'?prepareChromeAI(signal,fraction=>{if(current())setMessage(t('Preparing browser AI: {{percent}}%',{percent:Math.round(fraction*100)}));}):undefined;
    session?.catch(()=>{});
    let handedOver=false;
    try {
      const {sources,context}=await readReport();if(!current())return;
      const target=selection&&sources.find(file=>file.path===clean(selection.path));
      if(selection&&target?.content!==selection.base)throw new Error('The selected text changed. Select it again before asking AI.');
      const request=selection?`Change only this text in ${clean(selection.path)}, and nothing around it: ${JSON.stringify(selection.text)}. ${prompt}`:prompt;
      const focus=selection&&{path:clean(selection.path),line:lineAt(selection.base,selection.from),endLine:lineAt(selection.base,selection.to)};
      const job={files:sources,log:(outcome?.log||'').slice(-200000),request,context,focus,signal};
      waiting();
      let result:ContractResult&{partial?:boolean};
      if(using==='gemini') {
        let attachment;
        if(attach&&canAttach){let binary='';for(let at=0;at<pdf!.length;at+=0x8000)binary+=String.fromCharCode(...pdf!.subarray(at,at+0x8000));attachment={mimeType:'application/pdf',data:btoa(binary)};}
        result=await geminiRepair({...job,attachment,onSwitch:model=>{if(current())setMessage(t('Google is busy. Trying {{model}} as well…',{model:modelName(model)}));}});
      }else if(using==='openrouter')result=await openRouterRepair(job);
      else {handedOver=true;result=await chromeAIRepair({...job,prepared:session,onReady:waiting});}
      if(!current())return;
      if(selection&&result.edits.some(edit=>clean(edit.path)!==clean(selection.path)||!edit.content.startsWith(selection.base.slice(0,selection.from))||!edit.content.endsWith(selection.base.slice(selection.to))))throw new Error('AI changed text outside your selection. Request a new proposal.');
      const edits=await withCurrent(result.edits);if(!current())return;
      if(!edits.length&&!result.notes){setProblem(true);setMessage(result.explanation||t('AI did not propose a change. Describe the problem in your own words and try again.'));return;}
      setProposal({explanation:result.explanation,notes:result.notes,edits});
      setMessage(result.rejected.length?t('Some suggestions were discarded because they did not match the file.'):'');
    }catch(error){
      if(!current())return;
      setProblem(true);setMessage(t((error as Error).message));
      // A key Google refuses has to be replaced before anything else can work.
      if(error instanceof GeminiError&&error.problem==='invalid-key'){forgetGeminiKey();resume.current=true;setConnecting(true);}
    }finally{
      if(!handedOver)session?.then(value=>value.destroy?.()).catch(()=>{});
      if(current())setBusy(false);
    }
  }
  function connected() {
    setPicked('gemini');setConnecting(false);setMessage(t('Gemini is connected.'));setProblem(false);
    if(resume.current){resume.current=false;void ask('gemini');}
  }
  async function connectRouter() {
    const run=++generation.current;abort.current?.abort();abort.current=new AbortController();setBusy(true);setProblem(false);setMessage(t('Finish signing in and allow Aztex in the new window. Your report stays open.'));
    try{await connectOpenRouter(abort.current.signal);if(run!==generation.current)return;setPicked('openrouter');setConnecting(false);setMessage('');}
    catch(error){if(run===generation.current)setMessage(t((error as Error).message));}
    finally{if(run===generation.current)setBusy(false);}
  }
  async function apply() {
    if(!proposal)return;setBusy(true);
    try {
      const edits=proposal.edits.filter(edit=>edit.selected).map(edit=>({path:edit.path,base:edit.current,content:edit.content}));
      if(cloudProject(id))await cloudJSON(`/projects/${id}/patch`,{edits});else await applyWorkspaceEdits(id,edits);
      setProposal(undefined);setPrompt('');setSelection(undefined);setMessage('');
      document.dispatchEvent(new CustomEvent('trigger-compile',{detail:{queue:true}}));
      setOpen(false);
    }catch(error) {
      setMessage(t((error as Error).message));
      const edits:Edit[]=[];for(const edit of proposal.edits)edits.push({...edit,current:await readText(edit.path),selected:false});setProposal({...proposal,edits});
    }finally{setBusy(false);}
  }
  const change=(index:number,next:Partial<Edit>)=>setProposal(value=>value&&{...value,edits:value.edits.map((edit,at)=>at===index?{...edit,...next}:edit)});
  const repairing=failed&&!selection&&!prompt.trim(),label=t(failed?'Fix the error':'AI assistance');
  const use=(next:Service)=>{setPicked(next);setConnecting(false);setMessage('');setProblem(false);};
  const others=(Object.keys(NAMES) as Service[]).filter(name=>name!==service&&usable[name]);

  return <><button ref={trigger} type='button' className={`button az-ai-trigger${failed?' primary':''}`} aria-label={label} title={label} aria-expanded={open} onClick={()=>{if(open)close();else{setMessage('');setProblem(false);setOpen(true);}}}><AIAssistIcon/><span>{label}</span></button>
  {open&&createPortal(<>{!dock&&<div className='az-ai-scrim' onClick={close} aria-hidden='true'/>}
  <aside ref={panel} className={`az-ai-panel${dock?' is-docked':''}`} role='dialog' aria-modal='false' aria-label={t('AI assistance')}>
    <header><h2>{t(proposal?'Review changes':connecting?'Connect AI':failed&&!selection?'Fix the error':'AI assistance')}</h2>
      <div className='az-ai-header-actions'>
        <WorkspaceMenu label={service?t(NAMES[service]):t('Connect AI')}>
          <button type='button' className='button' disabled={busy} onClick={()=>gemini?use('gemini'):setConnecting(true)}>{t(gemini?'Use Gemini':'Connect Gemini')}</button>
          {chromeUsable&&<button type='button' className='button' disabled={busy} onClick={()=>use('chrome')}>{t(chrome==='available'?'Use the AI built into this browser':'Download the AI for this browser')}</button>}
          <button type='button' className='button' disabled={busy} onClick={()=>router?use('openrouter'):void connectRouter()}>{t(router?'Use OpenRouter':'Connect OpenRouter')}</button>
          {gemini&&<button type='button' className='button' disabled={busy} onClick={()=>forgetGeminiKey()}>{t('Remove the Gemini key')}</button>}
          {router&&<button type='button' className='button' disabled={busy} onClick={()=>disconnectOpenRouter()}>{t('Disconnect OpenRouter')}</button>}
        </WorkspaceMenu>
        <button data-ai-close type='button' aria-label={t('Close')} onClick={close}>×</button></div></header>
    <div className='az-ai-panel-body'>
      {connecting?<GeminiSetup onConnected={connected}/>:proposal?<>
        <p className='az-ai-explanation'>{proposal.explanation}</p>
        {proposal.notes&&<section className='az-ai-notes'><h3>{t('What you need to do yourself')}</h3>{proposal.notes.split(/\n{2,}/).map((paragraph,index)=><p key={index}>{paragraph}</p>)}</section>}
        {proposal.edits.map((edit,index)=><section className='lab-review-file' key={edit.path}>
          <h3>{edit.path}</h3>
          {edit.current!==edit.base&&<p role='alert'>{t('A collaborator changed this file while AI was working. Check the result below before applying.')}</p>}
          <TextDifference before={edit.current} after={edit.content} autoFocus={index===0}/>
          <details className='az-ai-advanced'><summary>{t('Edit the result by hand')}</summary><textarea rows={14} aria-label={edit.path} value={edit.content} onChange={event=>change(index,{content:event.target.value})}/></details>
          {proposal.edits.length>1&&<label className='az-check'><input type='checkbox' checked={edit.selected} onChange={event=>change(index,{selected:event.target.checked})}/>{t('Include this file')}</label>}
        </section>)}
        {proposal.byRule&&<button type='button' className='button az-ai-instead' disabled={busy} onClick={()=>void ask()}>{t('Ask AI instead')}</button>}
      </>:<>
        {selection&&<div className='az-ai-selection'><strong>{clean(selection.path)}</strong><pre>{selection.text.slice(0,2000)}</pre><button type='button' className='button' disabled={busy} onClick={()=>setSelection(undefined)}>{t('Use the whole report instead')}</button></div>}
        <label>{t('What should change?')}<textarea rows={3} value={prompt} disabled={busy} onChange={event=>setPrompt(event.target.value)} placeholder={t(failed&&!selection?'Leave empty to fix the error.':'For example: make this paragraph shorter.')}/></label>
        {canAttach&&<label className='az-check'><input type='checkbox' checked={attach} disabled={busy} onChange={event=>setAttach(event.target.checked)}/>{t('Let AI look at the PDF ({{size}} KB)',{size:Math.round(pdf!.length/1024)})}</label>}
        {busy?<button type='button' className='button az-ai-cancel' onClick={()=>{stop();setMessage(t('Request canceled. Your files are unchanged.'));}}>{t('Cancel request')}</button>
          :<button type='button' className='button primary az-ai-ask' disabled={!repairing&&!prompt.trim()} onClick={()=>void ask()}>{t(problem?'Try again':repairing?'Fix':'Ask AI')}</button>}
        {problem&&!busy&&others.map(name=><button type='button' className='button' key={name} onClick={()=>{setPicked(name);void ask(name);}}>{t('Try {{service}} instead',{service:t(NAMES[name])})}</button>)}
      </>}
      {message&&<p className={`az-ai-message${busy?' is-busy':''}`} role='status'>{message}</p>}
      {connecting&&<button type='button' className='button' onClick={()=>{resume.current=false;setConnecting(false);setMessage('');}}>{t('Back')}</button>}
      {!connecting&&!proposal&&service&&<p className='az-fine-print'>{t(service==='chrome'?'Your report stays on this device.':'Only the related source and error message are sent to {{service}}. Nothing changes until you apply it.',{service:t(NAMES[service])})}</p>}
    </div>
    {proposal&&!connecting&&<footer className='az-ai-review-actions'><div><button type='button' className='button' disabled={busy} onClick={()=>{setProposal(undefined);setMessage('');}}>{t('Discard')}</button><button type='button' className='button primary' disabled={busy||!proposal.edits.some(edit=>edit.selected)} onClick={()=>void apply()}>{t('Apply and recompile')}</button></div></footer>}
  </aside></>,dock||document.body)}</>;
}
