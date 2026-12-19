import {useEffect,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {setupLabels,type ReportProgress} from './reportProgress';
export default function ReportOpeningProgress({repository,progress}:{repository:string;progress?:ReportProgress}){
  const {t}=useTranslation(),[seconds,setSeconds]=useState(0);
  useEffect(()=>{const start=Date.now(),timer=setInterval(()=>setSeconds(Math.floor((Date.now()-start)/1000)),1000);return()=>clearInterval(timer);},[]);
  const total=progress?.totalBytes||progress?.total,done=progress?.totalBytes?progress.loadedBytes:progress?.completed;
  return <div className='az-opening' role='status' aria-live='polite'>
    <strong>{repository}</strong><div className='az-setup-stage'>{t(progress?setupLabels[progress.stage]:'Opening report')}</div>
    <progress aria-label={t('Report preparation progress')} max={total||1} value={total&&done!==undefined?Math.min(done,total):undefined}/>
    {progress?.file&&<span className='az-setup-file'>{progress.file}</span>}
    {progress?.totalBytes?<span>{((progress.loadedBytes||0)/1048576).toFixed(1)} / {(progress.totalBytes/1048576).toFixed(1)} MiB</span>:progress?.total?<span>{t('{{done}} / {{total}} files',{done:progress.completed||0,total:progress.total})}</span>:progress?.loadedBytes?<span>{(progress.loadedBytes/1048576).toFixed(1)} MiB</span>:null}
    <p>{t('Elapsed: {{seconds}} seconds',{seconds})}</p>
    {(progress?.stage==='template'||progress?.stage==='upload')&&<p>{t('The example report includes images and Chinese fonts. First setup transfers about 80 MiB; later openings use saved files.')}</p>}
  </div>;
}
