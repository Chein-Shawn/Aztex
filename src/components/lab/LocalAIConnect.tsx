import {useEffect,useState} from 'react';
import {useTranslation} from 'react-i18next';
import Modal from '../common/Modal';
import {fileStoreService} from '../../services/FileStoreService';
import {compileResultService,type CompileOutcome} from '../../services/CompileResultService';
import {cloudJSON} from './cloudRuntime';
import {cloudText} from './cloudProjects';

interface Edit {path:string;base:string;content:string;current?:string;selected?:boolean;}
export default function LocalAIConnect({id}:{id:string}) {
  const {t}=useTranslation();const [open,setOpen]=useState(false),[token,setToken]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[paired,setPaired]=useState(false);
  const [prompt,setPrompt]=useState(''),[proposal,setProposal]=useState<{explanation:string;edits:Edit[]}>();
  const [outcome,setOutcome]=useState<CompileOutcome|null>(null);
  useEffect(()=>compileResultService.subscribe(setOutcome),[]);
  useEffect(()=>{const reset=()=>setOutcome(null);document.addEventListener('aztex-compile-start',reset);return()=>document.removeEventListener('aztex-compile-start',reset);},[]);
  async function local(path:string,body?:unknown) {
    const response=await fetch(`http://127.0.0.1:9547${path}`,{method:body?'POST':'GET',headers:{Authorization:`Bearer ${token}`,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
    if(!response.ok){let error=t('Could not connect to the local Codex helper');try{error=(await response.json()).error||error;}catch{}throw new Error(error);}
    return response.json();
  }
  async function run() {
    setBusy(true);setMessage(t('Preparing a proposal with your local Codex. Shared files are not changed yet.'));
    try {
      await cloudJSON(`/projects/${id}/status`);await local('/health');
      const files=await fileStoreService.getAllFiles(false,false,false);
      const sources=[];
      for(const file of files.filter(f=>f.type==='file'&&/\.(tex|bib|sty|cls|txt|csv|md)$/i.test(f.path)&&!/(^|\/)\./.test(f.path)&&!/(^|\/)AGENTS\.md$/i.test(f.path)))sources.push({path:file.path.replace(/^\//,''),content:await cloudText(file.path,id)});
      const result=await local('/repair',{files:sources,prompt:prompt||t('Repair the LaTeX compilation errors and explain your changes. Preserve the report data and conclusions.'),log:(outcome?.log||'').slice(-200000)});
      const edits=[];
      for(const edit of result.edits)edits.push({...edit,current:await cloudText(edit.path,id),selected:false});
      setProposal({...result,edits});setMessage(edits.length?'':t('Codex did not propose any file changes.'));
    }catch(e){setMessage((e as Error).message);}finally{setBusy(false);}
  }
  async function refresh(){if(!proposal)return;const edits=[];for(const edit of proposal.edits)edits.push({...edit,current:await cloudText(edit.path,id),selected:false});setProposal({...proposal,edits});}
  async function apply(){
    if(!proposal)return;setBusy(true);
    try {
      await cloudJSON(`/projects/${id}/patch`,{edits:proposal.edits.filter(e=>e.selected).map(e=>({path:e.path,base:e.current,content:e.content}))});
      setMessage(t('Reviewed edits applied. Recompiling to check the result…'));setProposal(undefined);
      document.dispatchEvent(new CustomEvent('trigger-compile',{detail:{queue:true}}));
      setOpen(false);
    }catch(e){setMessage((e as Error).message);await refresh();}finally{setBusy(false);}
  }
  return <><button className={`button ${outcome&&outcome.status!==0?'az-ai-repair':''}`} onClick={()=>setOpen(true)}>{t(outcome&&outcome.status!==0?'Fix compilation with AI':'Local AI tools')}</button><Modal isOpen={open} onClose={()=>{if(!busy)setOpen(false);}} title={t('Review edits from your local Codex')} size='large'>
    <p>{t('Use your signed-in Codex subscription. Complete this setup once per browser session, then request repairs here.')}</p>
    <ol className='az-ai-steps'><li><strong>{t('1. Sign in to Codex')}</strong><p>{t('Open the official Codex app or CLI and sign in with ChatGPT.')} <a href='https://developers.openai.com/codex/cli' target='_blank' rel='noreferrer'>{t('Installation guide')} ↗</a></p></li><li><strong>{t('2. Start the local connection tool')}</strong><p><a href={`${__BASE_PATH__}/downloads/aztex-local-ai.mjs`} download>{t('Download the local helper')}</a> · <a href={`${__BASE_PATH__}/downloads/LOCAL-AI.md`} target='_blank' rel='noreferrer'>{t('Setup instructions')}</a></p><code>node aztex-local-ai.mjs</code></li><li><strong>{t('3. Pair this browser')}</strong><p>{t('Keep its terminal open and paste its temporary pairing token below. Allow local-network access if your browser asks.')}</p></li></ol>
    <label>{t('Temporary pairing token')}<input type='password' autoComplete='off' value={token} onChange={e=>setToken(e.target.value)} disabled={busy}/></label>
    <button className='az-button' disabled={busy||token.length<20} onClick={()=>void local('/health').then(()=>{setPaired(true);setMessage(t('Local tool connected. You can request a repair below.'));}).catch(e=>{setPaired(false);setMessage(e.message);})}>{t(paired?'Connection verified':'Check connection')}</button>
    <label>{t('Requested changes')}<textarea rows={3} value={prompt} onChange={e=>setPrompt(e.target.value)} placeholder={t('Repair compilation errors, or describe the changes you want.')} disabled={busy}/></label>
    <p>{t('Only report source text and the latest compiler log are sent to your local helper and Codex. Images, PDFs and fonts are excluded. Review the proposal before sharing any edits.')}</p>
    <button className='button primary' disabled={busy||token.length<20} onClick={()=>void run()}>{t('Ask my local Codex')}</button>
    {message&&<p role='status'>{t(message)}</p>}
    {proposal&&<><p>{proposal.explanation}</p>{proposal.edits.map((edit,index)=><section className='lab-review-file' key={edit.path}>
      <h3>{edit.path}</h3><details><summary>{t('Version sent to Codex')}</summary><pre>{edit.base}</pre></details>
      {edit.current!==edit.base&&<p role='alert'>{t('A collaborator changed this file while Codex was working. Compare and combine the versions below.')}</p>}
      <div className='lab-diff-columns'><div><h4>{t('Current shared version')}</h4><pre>{edit.current}</pre></div><div><h4>{t('Proposed combined result')}</h4><textarea rows={14} value={edit.content} onChange={e=>setProposal({...proposal,edits:proposal.edits.map((f,i)=>i===index?{...f,content:e.target.value}:f)})}/></div></div>
      <label><input type='checkbox' checked={Boolean(edit.selected)} onChange={e=>setProposal({...proposal,edits:proposal.edits.map((f,i)=>i===index?{...f,selected:e.target.checked}:f)})}/>{t('I reviewed this file and want to apply this result')}</label>
    </section>)}<div className='lab-actions'><button className='button' disabled={busy} onClick={()=>void refresh()}>{t('Compare latest versions')}</button><button className='button primary' disabled={busy||!proposal.edits.some(e=>e.selected)} onClick={()=>void apply()}>{t('Apply reviewed edits')}</button></div></>}
    <details><summary>{t('Using Claude Code')}</summary><p>{t('Use Claude Code in its official app or CLI with a locally linked report folder, then import and review disk changes. This helper does not connect Claude subscriptions through a third-party adapter.')}</p></details>
  </Modal></>;
}
