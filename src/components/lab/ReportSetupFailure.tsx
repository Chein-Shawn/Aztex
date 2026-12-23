import {useEffect,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {ReportSetupError,setupLabels} from './reportProgress';
export default function ReportSetupFailure({error,onRetry,onTakeover,onLeave}:{error:Error;onRetry:()=>void;onTakeover?:()=>void;onLeave?:()=>void}){
  const {t}=useTranslation(),[now,setNow]=useState(Date.now());
  useEffect(()=>{const until=error instanceof ReportSetupError?error.retryAt:undefined;if(!until)return;const timer=setTimeout(()=>setNow(Date.now()),Math.max(0,until-Date.now())+25);return()=>clearTimeout(timer);},[error]);
  const setup=error instanceof ReportSetupError?error:undefined,waiting=Boolean(setup?.retryAt&&setup.retryAt>now);
  return <div className='az-setup-error' role='alert'>
    <strong>{t('Could not prepare report')}</strong>
    {setup&&<p>{t('Stage: {{stage}}',{stage:t(setupLabels[setup.progress.stage])})}{setup.progress.file?` · ${setup.progress.file}`:''}</p>}
    {setup?.retryAt?<><p>{t('This report is being prepared on another device, or was interrupted there.')}</p><p>{t('If nobody is preparing it now, continue here. Otherwise wait until {{time}}.',{time:new Date(setup.retryAt).toLocaleTimeString()})}</p></>:<>
      {setup?.status===401&&<p>{t('GitHub sign-in expired. Sign in again and retry.')}</p>}
      {setup?.status===403&&<p>{t('GitHub rejected this operation. Check repository write permission or the API quota below.')}</p>}
      <p>{t(error.message)}</p>
    </>}
    <div className='az-setup-actions'>{waiting&&onTakeover?<button className='az-button az-primary' onClick={onTakeover}>{t('Continue here')}</button>:<button className='az-button az-primary' onClick={onRetry}>{t('Try again')}</button>}
    {onLeave&&<button className='az-button' onClick={onLeave}>{t('Back to my reports')}</button>}</div>
  </div>;
}
