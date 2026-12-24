// The one screen for short waits, so a visit does not flicker through several of them.
import {useEffect,useState} from 'react';
import {useTranslation} from 'react-i18next';
import '../../styles/waiting.css';

export default function Waiting({label='Opening Aztex',fill=false}:{label?:string;/** Inside a part of the page instead of all of it. */fill?:boolean}){
  const {t}=useTranslation(),[slow,setSlow]=useState(false);
  useEffect(()=>{const timer=setTimeout(()=>setSlow(true),6000);return()=>clearTimeout(timer);},[]);
  return <div className={`az-waiting${fill?' is-part':''}`} role='status' aria-live='polite'>
    <div className='az-waiting-page' aria-hidden='true'><i/><i/><i/><i/><i/></div>
    <strong>{t(label)}</strong>
    <p>{slow?t('Still loading. A slow connection can take a little longer.'):'\u00a0'}</p>
  </div>;
}
