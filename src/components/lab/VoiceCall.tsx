import {t} from '@/i18n';
import {useEffect,useRef,useState} from 'react';
import {VoiceSession,type VoiceMessage} from './voiceSession';
function RemoteAudio({stream}:{stream:MediaStream}){const ref=useRef<HTMLAudioElement>(null);useEffect(()=>{if(ref.current){ref.current.srcObject=stream;void ref.current.play().catch(()=>{});}return()=>{if(ref.current)ref.current.srcObject=null;};},[stream]);return <audio ref={ref} autoPlay controls/>;}
const explain=(error:any)=>['NotAllowedError','NotFoundError'].includes(error?.name)?t('Your microphone is unavailable, so you can only listen. Allow it in the browser to speak.'):String(error?.message||error);
// Voice part of the chat window. It keeps running while that window is closed,
// so `onActive` lets the button that reopens it show that a call is on.
export default function VoiceCall({id,onActive}:{id:string;onActive(active:boolean):void}){
  const [joined,setJoined]=useState(false),[speaking,setSpeaking]=useState(false),[muted,setMuted]=useState(false),[recording,setRecording]=useState(false),[count,setCount]=useState(0),[status,setStatus]=useState(''),[messages,setMessages]=useState<VoiceMessage[]>([]),[streams,setStreams]=useState<Record<string,MediaStream>>({});
  const session=useRef<VoiceSession|undefined>(undefined),recordTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  function leave(){clearTimeout(recordTimer.current);session.current?.close();session.current=undefined;setJoined(false);setSpeaking(false);setMuted(false);setRecording(false);setMessages([]);setStreams({});setCount(0);setStatus('');}
  useEffect(()=>()=>{clearTimeout(recordTimer.current);session.current?.close();session.current=undefined;},[id]);
  useEffect(()=>{onActive(joined);},[joined,onActive]);
  function speak(voice:VoiceSession){void voice.startCall().then(()=>{if(session.current===voice){setSpeaking(true);setMuted(false);}}).catch(error=>{if(session.current===voice)setStatus(explain(error));});}
  function join(){
    if(!window.RTCPeerConnection){setStatus(t('This browser does not support WebRTC audio.'));return;}
    const voice=new VoiceSession(id,setStatus,(key,stream)=>setStreams(old=>{const next={...old};if(stream)next[key]=stream;else delete next[key];return next;}),message=>setMessages(old=>[...old,message].slice(-10)),setCount);
    session.current=voice;voice.connect();setJoined(true);speak(voice);
  }
  function record(){
    if(recording){clearTimeout(recordTimer.current);session.current?.stopRecording();setRecording(false);return;}
    void session.current?.record().then(()=>{setRecording(true);recordTimer.current=setTimeout(()=>setRecording(false),15000);}).catch(error=>setStatus(explain(error)));
  }
  return <section className='az-voice' aria-label={t('Voice')}>
    <div className='az-voice-actions'>{!joined
      ?<button type='button' className='az-button' title={t('Talk with teammates who have this report open')} onClick={join}>{t('Start voice call')}</button>
      :<><strong role='status'>{count?t('In a call with {{count}} others',{count}):t('Waiting for teammates to join')}</strong>
        <button type='button' className='az-button' aria-pressed={speaking&&muted} onClick={()=>{if(!speaking){if(session.current)speak(session.current);return;}session.current?.mute(!muted);setMuted(!muted);}}>{!speaking?t('Turn on microphone'):muted?t('Unmute'):t('Mute')}</button>
        <button type='button' className='az-button' disabled={!count||!window.MediaRecorder} title={t('Up to 15 seconds. Voice messages are not saved.')} onClick={record}>{recording?t('Stop and send'):t('Record voice message')}</button>
        <button type='button' className='az-button az-leave' onClick={leave}>{t('Leave')}</button></>}
    </div>
    {status&&<p role='status'>{status}</p>}
    {Object.entries(streams).map(([key,stream])=><RemoteAudio key={key} stream={stream}/>)}
    {messages.map(message=><div key={message.id} className='az-voice-message'><strong>{message.name}</strong><audio controls src={message.url}/></div>)}
  </section>;
}
