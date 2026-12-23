// One path from a failed compile to a working PDF: ask, compare, apply.
import {useCallback,useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {useTranslation} from 'react-i18next';
import RepairReview,{type Proposal,type ReviewedChange} from './RepairReview';
import GeminiSetup from './GeminiSetup';
import {applyWorkspaceEdits} from './localWorkspace';
import {cloudJSON,cloudProject} from './cloudRuntime';
import {readReportSources,readSource} from './reportSources';
import {compileResultService,type CompileOutcome} from '../../services/CompileResultService';
import {latexService} from '../../services/LaTeXService';
import {repairReport,type RepairStep} from './reportRepair';
import {mainSource} from './reportDoctor';
import {followText,toEdits,type Change,type Texts} from './sourceChanges';
import {chromeAIState,chromeAIRepair,prepareChromeAI,type ChromeAIState} from './chromeAI';
import {connectOpenRouter,disconnectOpenRouter,openRouterAccount,openRouterRepair,subscribeOpenRouter} from './openRouterAI';
import {forgetGeminiKey,geminiKey,geminiRepair,subscribeGemini,GeminiError} from './aiProviders/gemini';
import {describeReportContext} from './reportContext';
import WorkspaceMenu from '../common/WorkspaceMenu';
import {AIAssistIcon} from '../common/Icons';
import type {ContractResult,SourceFile} from './aiEditContract';
import type {RepairJob} from './repairPrompt';

type Service='gemini'|'chrome'|'openrouter';
// Which problems to repair: all of them, or the ones named. The log is that of
// the list the reader pressed the button in.
interface Task {keys?:string[];log?:string;}
interface Selection {path:string;base:string;from:number;to:number;text:string;}
const NAMES:Record<Service,string>={gemini:'Gemini',chrome:'Browser AI',openrouter:'OpenRouter'};
// Google accepts attachments inside the request only up to a limit.
const LARGEST_PDF=12*1024*1024;
// Set once the reader has pressed the button under the note on what is sent.
const INFORMED='aztex-ai-informed';
const informed=()=>{try{return localStorage.getItem(INFORMED)==='1';}catch{return false;}};
const STEPS:Record<RepairStep,string>={checking:'Checking the report…',trying:'Trying the changes on a copy…',asking:'Asking {{service}}…',improving:'Some problems remain. Asking {{service}} once more…'};
const clean=(path:string)=>path.replace(/^\.?\//,'');
const lineAt=(text:string,offset:number)=>text.slice(0,offset).split('\n').length;
const modelName=(id:string)=>id.replace(/^gemini-/,'Gemini ').replace(/-/g,' ');

export default function AIAssistant({id}:{id:string}) {
  const {t}=useTranslation();
  const [open,setOpen]=useState(false),[prompt,setPrompt]=useState(''),[selection,setSelection]=useState<Selection>();
  const [proposal,setProposal]=useState<Proposal>(),[sources,setSources]=useState<SourceFile[]>([]),[task,setTask]=useState<Task>(),[outcome,setOutcome]=useState<CompileOutcome|null>(null);
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[problem,setProblem]=useState(false),[attach,setAttach]=useState(false);
  const [gemini,setGemini]=useState(()=>Boolean(geminiKey())),[router,setRouter]=useState(()=>Boolean(openRouterAccount())),[chrome,setChrome]=useState<ChromeAIState>('missing');
  const [picked,setPicked]=useState<Service>(),[connecting,setConnecting]=useState(false);
  // Closing or starting something else abandons the current request.
  const generation=useRef(0),abort=useRef<AbortController|undefined>(undefined),resume=useRef(false);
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
  // Every request is this one, whichever service answers it.
  async function askService(using:Service,job:RepairJob,extra:{session?:ReturnType<typeof prepareChromeAI>;current():boolean;ready?():void}):Promise<ContractResult> {
    if(using==='openrouter')return openRouterRepair(job);
    if(using==='chrome')return chromeAIRepair({...job,prepared:extra.session,onReady:extra.ready});
    let attachment;
    if(attach&&canAttach){let binary='';for(let at=0;at<pdf!.length;at+=0x8000)binary+=String.fromCharCode(...pdf!.subarray(at,at+0x8000));attachment={mimeType:'application/pdf',data:btoa(binary)};}
    return geminiRepair({...job,attachment,onSwitch:model=>{if(extra.current())setMessage(t('Google is busy. Trying {{model}} as well…',{model:modelName(model)}));}});
  }
  const begin=(note:string)=>{
    const run=++generation.current;abort.current?.abort();abort.current=new AbortController();
    setConnecting(false);setProposal(undefined);setProblem(false);setBusy(true);setMessage(note);
    return {current:()=>run===generation.current,signal:abort.current.signal};
  };
  const failure=(error:unknown)=>{
    setProblem(true);setMessage(t((error as Error).message));
    // A key Google refuses has to be replaced before anything else can work.
    if(error instanceof GeminiError&&error.problem==='invalid-key'){forgetGeminiKey();resume.current=true;setConnecting(true);}
  };
  const select=(changes:Change[]):ReviewedChange[]=>changes.map(change=>({...change,selected:true}));

  /** One press: certain repairs, then AI for the rest, each tried on a copy. */
  async function repair(next:Task|undefined=task,using=service) {
    const {current,signal}=begin(t(STEPS.checking)),log=next?.log??outcome?.log??'';
    // Chrome only starts its download right after a click, so ask for it first.
    let session=using==='chrome'?prepareChromeAI(signal,fraction=>{if(current())setMessage(t('Preparing browser AI: {{percent}}%',{percent:Math.round(fraction*100)}));}):undefined;
    session?.catch(()=>{});
    try {
      const {sources:files,inventory}=await readReportSources(id);if(!current())return;
      setSources(files);
      const context=describeReportContext(outcome,inventory,files.map(file=>file.path)),main=outcome?.mainFile||mainSource(files)?.path;
      const result=await repairReport({files,inventory:inventory.map(file=>file.path),log,pdf:outcome?Boolean(outcome.pdf?.length):true,only:next?.keys,signal,
        onStep:step=>{if(current())setMessage(t(STEPS[step],{service:using?t(NAMES[using]):''}));},
        ask:using&&(async({files:now,problems,report,log:said,giveUp})=>{
          const prepared=session;session=undefined;
          return askService(using,{files:now,log:said,report,places:problems.flatMap(problem=>problem.places.slice(0,4)),request:prompt,context,signal,giveUp},{session:prepared,current});
        }),
        trial:main?async(texts:Texts)=>{const tried=await latexService.trialCompile(main,texts);return tried&&{log:tried.log,pdf:Boolean(tried.pdf?.length)};}:undefined});
      if(!current())return;
      if(!result.changes.length&&!result.notes.length) {
        if(!using&&result.left.length){resume.current=true;setMessage('');setConnecting(true);return;}
        if(!result.left.length){setMessage(t('There is nothing to fix. Compile again to update the list.'));return;}
        setProblem(true);setMessage(result.explanation||t('AI did not propose a change. Describe the problem in your own words and try again.'));return;
      }
      setProposal({...result,changes:select(result.changes)});
      if(result.failure) {
        if(result.failure instanceof GeminiError&&result.failure.problem==='invalid-key')forgetGeminiKey();
        setProblem(true);setMessage(t((result.failure as Error).message));
      }else setMessage(result.rejected.length?t('Some suggestions were discarded because they did not match the file.'):'');
    }catch(error){if(current())failure(error);}
    finally{session?.then(value=>value.destroy?.()).catch(()=>{});if(current())setBusy(false);}
  }

  /** A request in the reader's own words, about the report or a selection. */
  async function ask(using=service) {
    if(!using){resume.current=true;setMessage('');setConnecting(true);return;}
    const {current,signal}=begin(t('Reading the report…')),waiting=()=>{if(current())setMessage(t('Asking {{service}}…',{service:t(NAMES[using])}));};
    const session=using==='chrome'?prepareChromeAI(signal,fraction=>{if(current())setMessage(t('Preparing browser AI: {{percent}}%',{percent:Math.round(fraction*100)}));}):undefined;
    session?.catch(()=>{});
    let handedOver=false;
    try {
      const {sources:files,inventory}=await readReportSources(id);if(!current())return;
      setSources(files);
      const target=selection&&files.find(file=>file.path===clean(selection.path));
      if(selection&&target?.content!==selection.base)throw new Error('The selected text changed. Select it again before asking AI.');
      const request=selection?`Change only this text in ${clean(selection.path)}, and nothing around it: ${JSON.stringify(selection.text)}. ${prompt}`:prompt;
      const focus=selection&&{path:clean(selection.path),line:lineAt(selection.base,selection.from),endLine:lineAt(selection.base,selection.to)};
      waiting();handedOver=using==='chrome';
      const result=await askService(using,{files,log:(outcome?.log||'').slice(-200000),request,context:describeReportContext(outcome,inventory,files.map(file=>file.path)),focus,signal},{session,current,ready:waiting});
      if(!current())return;
      if(selection&&result.edits.some(edit=>clean(edit.path)!==clean(selection.path)||!edit.content.startsWith(selection.base.slice(0,selection.from))||!edit.content.endsWith(selection.base.slice(selection.to))))throw new Error('AI changed text outside your selection. Request a new proposal.');
      const base:Texts=new Map(files.map(file=>[file.path,file.content]));
      const {changes}=result;
      if(!changes.length&&!result.notes){setProblem(true);setMessage(result.explanation||t('AI did not propose a change. Describe the problem in your own words and try again.'));return;}
      setProposal({explanation:result.explanation,base,changes:select(changes),notes:(result.noteList??(result.notes?[{text:result.notes}]:[])).map(note=>({text:note.text,problems:[]})),left:[]});
      setMessage(result.rejected.length?t('Some suggestions were discarded because they did not match the file.'):'');
    }catch(error){if(current())failure(error);}
    finally{if(!handedOver)session?.then(value=>value.destroy?.()).catch(()=>{});if(current())setBusy(false);}
  }

  const latex=!outcome||outcome.logType==='latex',repairing=Boolean(task)||failed&&latex&&!selection;
  const go=(using=service)=>{
    try{localStorage.setItem(INFORMED,'1');}catch{/* Then the note is simply shown again. */}
    if(repairing)void repair(task,using);else void ask(using);
  };
  // What is sent is shown once before the first request; after that one press is enough.
  const quick=useRef<(next?:Task)=>void>(()=>{});
  useEffect(()=>{quick.current=next=>{if(!service||service==='chrome'||informed())void repair(next);};});
  useEffect(()=>{
    const start=(detail:Partial<Selection>&{message?:string}&Task)=>{
      const next=detail.keys||detail.log?{keys:detail.keys,log:detail.log}:undefined;
      stop();setProposal(undefined);setMessage('');setProblem(false);setTask(next);setSelection(detail.text?detail as Selection:undefined);setPrompt(detail.message?String(detail.message).slice(0,2000):'');setOpen(true);
      if(next)quick.current(next);
    };
    const selected=(event:Event)=>{const {detail}=event as CustomEvent;if(detail?.projectId===id)start(detail);};
    const error=(event:Event)=>start((event as CustomEvent).detail||{});
    document.addEventListener('aztex-ai-selection',selected);document.addEventListener('aztex-ai-fix-error',error);
    return()=>{document.removeEventListener('aztex-ai-selection',selected);document.removeEventListener('aztex-ai-fix-error',error);};
  },[id,stop]);

  function connected() {
    setPicked('gemini');setConnecting(false);setMessage(t('Gemini is connected.'));setProblem(false);
    if(resume.current){resume.current=false;go('gemini');}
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
      const chosen=proposal.changes.filter(change=>change.selected),texts=new Map(proposal.base),moved:Change[]=[];let lost=0;
      // Someone may have kept writing meanwhile; the changes follow their text.
      for(const path of new Set(chosen.map(change=>change.path))) {
        const now=await readSource(id,`/${path}`),result=followText(proposal.base.get(path)||'',now,chosen.filter(change=>change.path===path));
        texts.set(path,now);moved.push(...result.changes);lost+=result.lost.length;
      }
      const edits=toEdits(texts,moved);
      if(lost) {
        setProposal({...proposal,base:texts,changes:select(moved)});setProblem(true);
        setMessage(t('A collaborator changed {{count}} of these places, so they were left out. Check the rest before applying.',{count:lost}));return;
      }
      if(cloudProject(id))await cloudJSON(`/projects/${id}/patch`,{edits});else await applyWorkspaceEdits(id,edits);
      setProposal(undefined);setPrompt('');setSelection(undefined);setTask(undefined);setMessage('');
      document.dispatchEvent(new CustomEvent('trigger-compile',{detail:{queue:true}}));
      setOpen(false);
    }catch(error){setMessage(t((error as Error).message));}
    finally{setBusy(false);}
  }
  const change=(index:number,next:Partial<ReviewedChange>)=>setProposal(value=>value&&{...value,changes:value.changes.map((item,at)=>at===index?{...item,...next}:item)});
  const label=t(failed?'Fix the error':'AI assistance');
  const use=(next:Service)=>{setPicked(next);setConnecting(false);setMessage('');setProblem(false);};
  const others=(Object.keys(NAMES) as Service[]).filter(name=>name!==service&&usable[name]);

  return <><button ref={trigger} type='button' className={`button az-ai-trigger${failed?' primary':''}`} aria-label={label} title={label} aria-expanded={open} onClick={()=>{if(open)close();else{setMessage('');setProblem(false);setOpen(true);if(failed&&latex&&!proposal&&!selection){setTask({});quick.current({});}}}}><AIAssistIcon/><span>{label}</span></button>
  {open&&createPortal(<>{!dock&&<div className='az-ai-scrim' onClick={close} aria-hidden='true'/>}
  <aside ref={panel} className={`az-ai-panel${dock?' is-docked':''}`} role='dialog' aria-modal='false' aria-label={t('AI assistance')}>
    <header><h2>{t(proposal?'Review changes':connecting?'Connect AI':repairing?'Fix all problems':'AI assistance')}</h2>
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
        <RepairReview proposal={proposal} files={sources} onChange={change} onAsk={!busy&&!proposal.asked&&proposal.before&&proposal.left.length?()=>service?go():(resume.current=true,setConnecting(true)):undefined}/>
      </>:<>
        {selection&&<div className='az-ai-selection'><strong>{clean(selection.path)}</strong><pre>{selection.text.slice(0,2000)}</pre><button type='button' className='button' disabled={busy} onClick={()=>setSelection(undefined)}>{t('Use the whole report instead')}</button></div>}
        <label>{t(repairing?'Anything AI should know (optional)':'What should change?')}<textarea rows={3} value={prompt} disabled={busy} onChange={event=>setPrompt(event.target.value)} placeholder={repairing?'':t('For example: make this paragraph shorter.')}/></label>
        {canAttach&&<label className='az-check'><input type='checkbox' checked={attach} disabled={busy} onChange={event=>setAttach(event.target.checked)}/>{t('Let AI look at the PDF ({{size}} KB)',{size:Math.round(pdf!.length/1024)})}</label>}
        {busy?<button type='button' className='button az-ai-cancel' onClick={()=>{stop();setMessage(t('Request canceled. Your files are unchanged.'));}}>{t('Cancel request')}</button>
          :<button type='button' className='button primary az-ai-ask' disabled={!repairing&&!prompt.trim()} onClick={()=>go()}>{t(problem?'Try again':repairing?'Fix all problems':'Ask AI')}</button>}
        {problem&&!busy&&others.map(name=><button type='button' className='button' key={name} onClick={()=>{setPicked(name);go(name);}}>{t('Try {{service}} instead',{service:t(NAMES[name])})}</button>)}
      </>}
      {message&&<p className={`az-ai-message${busy?' is-busy':''}`} role='status'>{message}</p>}
      {connecting&&<button type='button' className='button' onClick={()=>{resume.current=false;setConnecting(false);setMessage('');}}>{t('Back')}</button>}
      {!connecting&&!proposal&&service&&<p className='az-fine-print'>{t(service==='chrome'?'Your report stays on this device.':'The report text, the error list and the file names are sent to {{service}}. Pictures are not. Nothing changes until you apply it.',{service:t(NAMES[service])})}</p>}
    </div>
    {proposal&&!connecting&&<footer className='az-ai-review-actions'><div><button type='button' className='button' disabled={busy} onClick={()=>{setProposal(undefined);setTask(undefined);setMessage('');}}>{t('Discard')}</button><button type='button' className='button primary' disabled={busy||!proposal.changes.some(item=>item.selected)} onClick={()=>void apply()}>{t('Apply and recompile')}</button></div></footer>}
  </aside></>,dock||document.body)}</>;
}
