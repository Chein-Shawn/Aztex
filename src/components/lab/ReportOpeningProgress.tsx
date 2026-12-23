import {useState} from 'react';
import {useTranslation} from 'react-i18next';
import {setupLabels,setupSteps,type ReportProgress} from './reportProgress';
export default function ReportOpeningProgress({repository,progress,onCancel}:{repository:string;progress?:ReportProgress;onCancel?:()=>void}){
  const [cancelling,setCancelling]=useState(false);
  const {t}=useTranslation(),step=Math.max(0,setupSteps.findIndex(item=>item.stages.includes(progress?.stage||'verify')));
  const total=progress?.totalBytes||progress?.total,done=progress?.totalBytes?progress.loadedBytes:progress?.completed;
  return <div className='az-opening' role='status' aria-live='polite'>
    <strong>{repository}</strong><div className='az-setup-stage'>{t('Step {{step}} of {{total}}: {{name}}',{step:step+1,total:setupSteps.length,name:t(step===3&&progress?.firstOpening?'First GitHub backup':setupSteps[step].label)})}</div>
    <ol className='az-setup-steps'>{setupSteps.map((item,index)=><li key={item.label} className={index<step?'is-done':index===step?'is-current':''} aria-current={index===step?'step':undefined}><span>{index<step?'✓':index+1}</span>{t(index===3&&progress?.firstOpening?'First GitHub backup':item.label)}</li>)}</ol>
    <p>{t(progress?.firstOpening&&(progress.stage==='upload'||progress.stage==='backup')?'First opening: backing up report to GitHub':progress?.stage==='backup'?'Checking the latest GitHub version':progress?setupLabels[progress.stage]:'Opening report')}</p>
    <progress aria-label={t('Report preparation progress')} max={total||1} value={total&&done!==undefined?Math.min(done,total):undefined}/>
    {progress?.file&&<span className='az-setup-file'>{progress.file}</span>}
    {progress?.totalBytes?<span>{((progress.loadedBytes||0)/1048576).toFixed(1)} / {(progress.totalBytes/1048576).toFixed(1)} MiB</span>:progress?.total?<span>{t('{{done}} / {{total}} files',{done:progress.completed||0,total:progress.total})}</span>:progress?.loadedBytes?<span>{(progress.loadedBytes/1048576).toFixed(1)} MiB</span>:null}
    {progress?.message&&<p>{t(progress.message)}</p>}
    {(progress?.stage==='template'||progress?.stage==='upload')&&<p>{t('First setup transfers the selected files and fonts. The progress bar shows the current step.')}</p>}
    {onCancel&&<button type='button' className='az-button az-cancel-opening' disabled={cancelling||progress?.final} onClick={()=>{setCancelling(true);onCancel();}}>{t(progress?.final?'Almost done…':cancelling?'Cancelling…':'Cancel')}</button>}
  </div>;
}
