import {useEffect,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {ReportSetupError,setupLabels} from './reportProgress';
export default function ReportSetupFailure({error,onRetry}:{error:Error;onRetry:()=>void}){
  const {t}=useTranslation(),[now,setNow]=useState(Date.now());
  useEffect(()=>{const until=error instanceof ReportSetupError?error.retryAt:undefined;if(!until)return;const timer=setTimeout(()=>setNow(Date.now()),Math.max(0,until-Date.now())+25);return()=>clearTimeout(timer);},[error]);
  const setup=error instanceof ReportSetupError?error:undefined,waiting=Boolean(setup?.retryAt&&setup.retryAt>now);
  return <div className='az-setup-error' role='alert'>
    <strong>{t('Could not prepare report')}</strong>
    {setup&&<p>{t('Stage: {{stage}}',{stage:t(setupLabels[setup.progress.stage])})}{setup.progress.file?` · ${setup.progress.file}`:''}</p>}
    {setup?.retryAt?<><p>{t('Another tab may still be preparing this report, or a previous attempt was interrupted.')}</p><p>{t('You can retry after {{time}}. If another tab is still preparing, let it finish first.',{time:new Date(setup.retryAt).toLocaleTimeString()})}</p></>:<>
      {setup?.status===401&&<p>{t('GitHub sign-in expired. Sign in again and retry.')}</p>}
      {setup?.status===403&&<p>{t('GitHub rejected this operation. Check repository write permission or the API quota below.')}</p>}
      <p>{t(error.message)}</p>
    </>}
    <button className='az-button' disabled={waiting} onClick={onRetry}>{t(waiting?'Waiting for the setup reservation to expire':'Try again')}</button>
  </div>;
}
