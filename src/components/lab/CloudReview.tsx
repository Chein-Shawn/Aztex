import ConflictBlocks,{unresolvedMerge} from './ConflictBlocks';
import {threeWayMerge} from '../../utils/textDiffUtils';
import TextDifference from './TextDifference';
import {useEffect,useState} from 'react';
import {useTranslation} from 'react-i18next';
import Modal from '../common/Modal';
import {cloudJSON} from './cloudRuntime';
export interface Change {path:string;binary:boolean;deleted?:boolean;base:string;ours:string;theirs:string;}
interface Review {generation:number;remoteHead:string;files:Change[];}
export default function CloudReview({id,onClose}:{id:string;onClose:()=>void}) {
  const {t}=useTranslation();const [review,setReview]=useState<Review>();const [error,setError]=useState('');const [busy,setBusy]=useState(false);
  const [choices,setChoices]=useState<Record<string,{action:'keep'|'incoming'|'merge';content?:string}>>({});
  async function load(){setBusy(true);try{setReview(await cloudJSON(`/projects/${id}/review`));setChoices({});setError('');}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  useEffect(()=>{void load();},[id]);
  async function integrate(){if(!review)return;setBusy(true);try{await cloudJSON(`/projects/${id}/resolve`,{generation:review.generation,remoteHead:review.remoteHead,decisions:review.files.map(f=>({path:f.path,...choices[f.path]}))});onClose();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  return <Modal isOpen onClose={onClose} title={t('Review GitHub changes')} size='large'>
    <p>{t('Automatic backup is paused. Compare the shared workspace with the incoming GitHub version, then choose a result for every file.')}</p>
    {error&&<p role='alert'>{t(error)}</p>}
    {review?.files.map(f=><section className='lab-review-file' key={f.path}>
      <h3>{f.path}</h3>
      {!f.binary&&<><details><summary>{t('Common saved version')}</summary><pre>{f.base}</pre></details><div className='lab-diff-columns'><div><h4>{t('Current shared version')}</h4><TextDifference before={f.base} after={f.ours}/></div><div><h4>{t('Incoming GitHub version')}</h4><TextDifference before={f.base} after={f.theirs}/></div></div></>}
      {f.binary&&<p>{t('Binary file changed. Choose which version to keep.')}{f.deleted&&` ${t('Incoming version removes this file.')}`}</p>}
      <div className='lab-actions'>
        <button className='button' aria-pressed={choices[f.path]?.action==='keep'} onClick={()=>setChoices({...choices,[f.path]:{action:'keep'}})}>{t('Keep shared version')}</button>
        <button className='button' aria-pressed={choices[f.path]?.action==='incoming'} onClick={()=>setChoices({...choices,[f.path]:{action:'incoming'}})}>{t('Use incoming version')}</button>
        {!f.binary&&<button className='button' aria-pressed={choices[f.path]?.action==='merge'} onClick={()=>setChoices({...choices,[f.path]:{action:'merge',content:threeWayMerge(f.base,f.ours,f.theirs).merged}})}>{t('Edit combined result')}</button>}
      </div>
      {choices[f.path]?.action==='merge'&&<><ConflictBlocks key={review.remoteHead+':'+review.generation+':'+f.path} base={f.base} ours={f.ours} theirs={f.theirs} onChange={content=>setChoices(old=>({...old,[f.path]:{action:'merge',content}}))}/><textarea aria-label={t('Combined result')} rows={14} value={choices[f.path].content} onChange={e=>setChoices({...choices,[f.path]:{action:'merge',content:e.target.value}})}/>{unresolvedMerge(choices[f.path]?.content||'')&&<p role='status'>{t('Choose all conflicting blocks or remove the conflict markers before integrating.')}</p>}</>}
    </section>)}
    <div className='lab-actions'><button className='button primary' disabled={busy||!review||review.files.some(f=>!choices[f.path]||choices[f.path]?.action==='merge'&&unresolvedMerge(choices[f.path]?.content||''))} onClick={()=>void integrate()}>{t('Integrate reviewed changes')}</button><button className='button' disabled={busy} onClick={()=>void load()}>{t('Compare latest versions')}</button></div>
    <p>{t('If a collaborator edits during review, integration stops and asks you to compare the latest version. Existing Git history is preserved.')}</p>
  </Modal>;
}
