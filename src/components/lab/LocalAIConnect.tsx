import TextDifference from './TextDifference';
import {readWorkspaceText,applyWorkspaceEdits} from './localWorkspace';
import {cloudProject} from './cloudRuntime';
import {useEffect,useState} from 'react';
import MacAISetup from './MacAISetup';
import {localAIToken,rememberLocalAI,forgetLocalAI,setLocalAIReady,subscribeLocalAI,localAIRequest} from './localAIConnection';
import {useTranslation} from 'react-i18next';
import Modal from '../common/Modal';
import {fileStoreService} from '../../services/FileStoreService';
import {compileResultService,type CompileOutcome} from '../../services/CompileResultService';
import {cloudJSON} from './cloudRuntime';
import {cloudText} from './cloudProjects';

interface Edit {path:string;base:string;content:string;current?:string;selected?:boolean;}
export default function LocalAIConnect({id}:{id:string}) {
  const {t}=useTranslation();const [open,setOpen]=useState(false),[token,setToken]=useState(localAIToken),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[paired,setPaired]=useState(false);
  const [provider,setProvider]=useState('codex'),[connection,setConnection]=useState('native'),[apiKey,setApiKey]=useState(''),[model,setModel]=useState(''),[models,setModels]=useState<string[]>([]),[installed,setInstalled]=useState<Record<string,{installed:boolean}>>({});
  const [account,setAccount]=useState('checking'),[selection,setSelection]=useState<{path:string;base:string;from:number;to:number;text:string}>();
  const [prompt,setPrompt]=useState(''),[proposal,setProposal]=useState<{explanation:string;edits:Edit[]}>();
  const [outcome,setOutcome]=useState<CompileOutcome|null>(null);
  useEffect(()=>compileResultService.subscribe(setOutcome),[]);
  useEffect(()=>{const reset=()=>setOutcome(null);document.addEventListener('aztex-compile-start',reset);return()=>document.removeEventListener('aztex-compile-start',reset);},[]);
  async function local(path:string,body?:unknown){return localAIRequest(path,token,body);}
  const readText=(path:string)=>cloudProject(id)?cloudText(path,id):readWorkspaceText(id,path);
  useEffect(()=>subscribeLocalAI(()=>{const incoming=localAIToken();if(incoming!==token){setToken(incoming);setPaired(false);if(incoming)setOpen(true);}}),[token]);
  useEffect(()=>{
    const handle=(event:Event)=>{const detail=(event as CustomEvent).detail;if(detail?.projectId!==id)return;setSelection(detail.setup?undefined:detail);setPrompt('');setProposal(undefined);setOpen(true);};
    document.addEventListener('aztex-ai-selection',handle);return()=>document.removeEventListener('aztex-ai-selection',handle);
  },[id]);
  useEffect(()=>{
    if(token.length<20){setPaired(false);setLocalAIReady(false);return;}
    let active=true;
    const check=async()=>{try{await localAIRequest('/health',token);const tools=await localAIRequest('/providers',token);const result=provider==='codex'?await localAIRequest('/account',token):{state:tools[provider]?.installed?'ready':'unavailable'};if(active){setInstalled(tools);setPaired(true);setAccount(result.state||'unavailable');}}catch{if(active){setPaired(false);setAccount('unavailable');setLocalAIReady(false);}}};
    void check();const timer=open?setInterval(()=>{if(!document.hidden)void check();},15000):undefined;const focus=()=>void check();window.addEventListener('focus',focus);return()=>{active=false;clearInterval(timer);window.removeEventListener('focus',focus);};
  },[token,open,provider]);
  const usable=paired&&(connection==='api'?Boolean(model&&(provider==='ollama'||apiKey.trim())):account==='ready');
  useEffect(()=>{setLocalAIReady(usable);},[usable]);
  async function run() {
    setBusy(true);setMessage(t('Preparing suggested edits with your AI tool. Shared files are not changed yet.'));
    try {
      if(cloudProject(id))await cloudJSON(`/projects/${id}/status`);await local('/health');
      const files=await fileStoreService.getAllFiles(false,false,false);
      const sources=[];
      for(const file of files.filter(f=>(!selection||f.path.replace(/^\//,'')===selection.path.replace(/^\//,''))&&f.type==='file'&&/\.(tex|ltx|latex|bib|bst|sty|cls|txt|csv|md)$/i.test(f.path)&&!/(^|\/)\./.test(f.path)&&!/(^|\/)AGENTS\.md$/i.test(f.path)))sources.push({path:file.path.replace(/^\//,''),content:await readText(file.path)});
      if(selection&&sources[0]?.content!==selection.base)throw new Error('The selected text changed. Select it again before asking AI.');
      const instruction=selection?`Modify only the selected text in ${selection.path} between offsets ${selection.from} and ${selection.to}. Keep everything before and after it unchanged. Selected text: ${JSON.stringify(selection.text)}. User request: ${prompt}`:prompt;
      const result=await local('/repair',{provider,connection,apiKey:connection==='api'?apiKey:undefined,model,files:sources,prompt:instruction||t('Repair the LaTeX compilation errors and explain your changes. Preserve the report data and conclusions.'),log:(outcome?.log||'').slice(-200000)});
      if(selection&&result.edits.some((edit:any)=>!edit.content.startsWith(selection.base.slice(0,selection.from))||!edit.content.endsWith(selection.base.slice(selection.to))))throw new Error('AI changed text outside your selection. Request a new proposal.');
      const edits=[];
      for(const edit of result.edits)edits.push({...edit,current:await readText(edit.path),selected:false});
      setProposal({...result,edits});setMessage(edits.length?'':t('AI did not propose any file changes.'));
    }catch(e){setMessage((e as Error).message);}finally{setBusy(false);}
  }
  async function refresh(){if(!proposal)return;const edits=[];for(const edit of proposal.edits)edits.push({...edit,current:await readText(edit.path),selected:false});setProposal({...proposal,edits});}
  async function apply(){
    if(!proposal)return;setBusy(true);
    try {
      const edits=proposal.edits.filter(e=>e.selected).map(e=>({path:e.path,base:e.current!,content:e.content}));
      if(cloudProject(id))await cloudJSON(`/projects/${id}/patch`,{edits});else await applyWorkspaceEdits(id,edits);
      setMessage(t('Reviewed edits applied. Recompiling to check the result…'));setProposal(undefined);
      document.dispatchEvent(new CustomEvent('trigger-compile',{detail:{queue:true}}));
      setOpen(false);
    }catch(e){setMessage((e as Error).message);await refresh();}finally{setBusy(false);}
  }
  return <><button className={`button ${outcome&&outcome.status!==0?'az-ai-repair':''}`} onClick={()=>setOpen(true)}>{t(outcome&&outcome.status!==0?'Fix compilation with AI':'Local AI tools')}</button><Modal isOpen={open} onClose={()=>{if(!busy)setOpen(false);}} title={t('Review AI suggested edits')} size='large'>
    <p>{t('Reuse the official tool’s valid login. Sign in only for initial setup or when it expires; Aztex does not store AI login credentials on its servers.')}</p>
    <label>{t("AI service")}<select value={provider} onChange={e=>{const value=e.target.value;setProvider(value);setConnection(['codex','claude','gemini'].includes(value)?'native':'api');setApiKey('');setModel('');setModels([]);setMessage('');}}>{[['codex','ChatGPT（Codex）'],['gemini','Gemini'],['claude','Claude'],['deepseek','DeepSeek'],['kimi','Kimi'],['qwen','Qwen'],['ollama',t("Ollama (local models)")]].map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
    {['gemini','claude'].includes(provider)&&<label>{t("Connection")}<select value={connection} onChange={e=>setConnection(e.target.value)}><option value='native'>{t("Official local tool · Reuse your login")}</option><option value='api'>{t("Your API key · Provider billing / free quota")}</option></select></label>}
    {provider!=='codex'&&connection==='native'&&<p>{installed[provider]?.installed?t("Official tool found. Its existing login is reused; availability depends on your account."):t("Official tool not found. Install it and sign in once using the official instructions, then return to Aztex.")} <a href={provider==='claude'?'https://code.claude.com/docs/en/setup':'https://geminicli.com/docs/get-started/'} target='_blank' rel='noreferrer'>{t("Official setup")}</a>{t("Aztex does not switch to another account or paid API.")}</p>}
    {connection==='api'&&<section className='az-ai-setup'><p>{provider==='ollama'?t("Use Ollama on this computer. No cloud account is needed; install a model and start Ollama first."):t("Use your own API quota. A chat subscription does not include API access. Keys stay in page memory and go through the local helper to the provider, never the Aztex server.")}</p>{provider!=='ollama'&&<label>{t("Your API key")}<input type='password' autoComplete='off' value={apiKey} onChange={e=>setApiKey(e.target.value)}/></label>}<button disabled={!paired||busy||(provider!=='ollama'&&!apiKey.trim())} onClick={()=>{setBusy(true);void local('/models',{provider,apiKey}).then(result=>{setModels(result.models);setModel(result.models[0]||'');}).catch(e=>setMessage(e.message)).finally(()=>setBusy(false));}}>{t("Load available models")}</button><label>{t("Model")}<input list='aztex-ai-models' value={model} onChange={e=>setModel(e.target.value)} placeholder={t("Load models or enter a model ID available to your account")}/><datalist id='aztex-ai-models'>{models.map(m=><option key={m} value={m}/>)}</datalist></label></section>}
    {!paired&&<><a className='az-button' href={`http://127.0.0.1:9547/connect?project=${encodeURIComponent(id)}`} target='_blank' rel='noreferrer'>{t("Connect a running helper")}</a><MacAISetup project={id} provider={provider}/></>}
    {paired&&provider==='codex'&&<div className='az-notice' role='status'>{t(account==='ready'?'Codex is ready with your ChatGPT account.':account==='signed-out'?'The assistant is connected. Sign in with ChatGPT to continue.':account==='api-key'?'Codex currently uses an API key. Sign in with ChatGPT to use your subscription.':'The assistant needs attention. Restart it or download the latest version.')}</div>}
    {paired&&provider==='codex'&&account!=='ready'&&<button className='az-button az-primary' disabled={busy} onClick={()=>{setBusy(true);void local('/login',{}).then(()=>setMessage(t('Complete sign-in in the official OpenAI page. Aztex checks automatically.'))).catch(e=>setMessage(e.message)).finally(()=>setBusy(false));}}>{t('Sign in with ChatGPT')}</button>}
    {paired&&<button className='az-button' disabled={busy} onClick={()=>{forgetLocalAI();setToken('');setApiKey('');setProposal(undefined);setPaired(false);}}>{t('Disconnect Aztex from this helper')}</button>}
    <details><summary>{t('Advanced: pair manually or use another system')}</summary><p><a href={`${__BASE_PATH__}/downloads/aztex-local-ai.mjs`} download>{t('Download the local helper')}</a> · <a href={`${__BASE_PATH__}/downloads/LOCAL-AI.md`} target='_blank' rel='noreferrer'>{t('Setup instructions')}</a></p><p>{t('This manual method needs Node.js 20 or later. The Mac assistant prepares it automatically.')}</p><label>{t('Temporary pairing token')}<input type='password' autoComplete='off' value={token} onChange={e=>{setToken(e.target.value);rememberLocalAI(e.target.value);}} disabled={busy}/></label></details>
    {selection&&<div className='az-option-card'><div><strong>{t('Selected text')}: {selection.path}</strong><pre>{selection.text.slice(0,2000)}</pre><button onClick={()=>setSelection(undefined)}>{t('Use full-report AI tools')}</button></div></div>}
    <label>{t('Requested changes')}<textarea rows={3} value={prompt} onChange={e=>setPrompt(e.target.value)} placeholder={t('Repair compilation errors, or describe the changes you want.')} disabled={busy}/></label>
    <p>{t('Only report source text and the latest compiler log are sent to your helper and chosen AI provider. Images, PDFs and fonts are excluded. Review suggested edits before applying them.')}</p>
    <button className='button primary' disabled={busy||!usable||Boolean(selection&&!prompt.trim())} onClick={()=>void run()}>{busy?t("Preparing suggested edits…"):t("Ask AI for suggested edits")}</button>
    {message&&<p role='status'>{t(message)}</p>}
    {proposal&&<><p>{proposal.explanation}</p>{proposal.edits.map((edit,index)=><section className='lab-review-file' key={edit.path}>
      <h3>{edit.path}</h3><details><summary>{t('Version sent to AI')}</summary><pre>{edit.base}</pre></details>
      {edit.current!==edit.base&&<p role='alert'>{t('A collaborator changed this file while AI was working. Compare and combine the versions below.')}</p>}
      <div className='lab-diff-columns'><div><h4>{t('Current shared version')}</h4><TextDifference before={edit.base} after={edit.current||''}/></div><div><h4>{t('Proposed combined result')}</h4><textarea rows={14} value={edit.content} onChange={e=>setProposal({...proposal,edits:proposal.edits.map((f,i)=>i===index?{...f,content:e.target.value}:f)})}/></div></div>
      <label><input type='checkbox' checked={Boolean(edit.selected)} onChange={e=>setProposal({...proposal,edits:proposal.edits.map((f,i)=>i===index?{...f,selected:e.target.checked}:f)})}/>{t('I reviewed this file and want to apply this result')}</label>
    </section>)}<div className='lab-actions'><button className='button' disabled={busy} onClick={()=>void refresh()}>{t('Compare latest versions')}</button><button className='button primary' disabled={busy||!proposal.edits.some(e=>e.selected)} onClick={()=>void apply()}>{t('Apply reviewed edits')}</button></div></>}
    <p className='az-fine-print'>{t("Review every suggestion before applying it. Official tools reuse their valid login sessions; disconnecting Aztex does not sign your IDE out.")}</p>
  </Modal></>;
}
