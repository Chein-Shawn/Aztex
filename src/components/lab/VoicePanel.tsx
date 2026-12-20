import {t} from '@/i18n';
import {useEffect,useRef,useState} from 'react';
import Modal from '../common/Modal';
import {VoiceSession,type VoiceMessage} from './voiceSession';
function RemoteAudio({stream}:{stream:MediaStream}){const ref=useRef<HTMLAudioElement>(null);useEffect(()=>{if(ref.current){ref.current.srcObject=stream;void ref.current.play().catch(()=>{});}return()=>{if(ref.current)ref.current.srcObject=null;};},[stream]);return <audio ref={ref} autoPlay controls/>;}
export default function VoicePanel({id}:{id:string}){
  const [open,setOpen]=useState(false),[joined,setJoined]=useState(false),[calling,setCalling]=useState(false),[muted,setMuted]=useState(false),[recording,setRecording]=useState(false),[count,setCount]=useState(0),[status,setStatus]=useState(''),[messages,setMessages]=useState<VoiceMessage[]>([]),[streams,setStreams]=useState<Record<string,MediaStream>>({});
  const session=useRef<VoiceSession|undefined>(undefined),recordTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  function leave(){clearTimeout(recordTimer.current);session.current?.close();session.current=undefined;setJoined(false);setCalling(false);setRecording(false);setMessages([]);setStreams({});setCount(0);}
  useEffect(()=>()=>{clearTimeout(recordTimer.current);session.current?.close();},[id]);
  function join(){if(!window.RTCPeerConnection){setStatus(t("This browser does not support WebRTC audio."));return;}const voice=new VoiceSession(id,setStatus,(key,stream)=>setStreams(old=>{const next={...old};if(stream)next[key]=stream;else delete next[key];return next;}),message=>setMessages(old=>[...old,message].slice(-10)),setCount);session.current=voice;voice.connect();setJoined(true);}
  return <><button className='az-button' onClick={()=>setOpen(true)}>{t("Voice")}</button><Modal isOpen={open} onClose={()=>{leave();setOpen(false);}} title={t("Team voice")} size='medium'>
    <p>{t("Connect directly to teammates. No recording backup or relay is provided; voice messages disappear on refresh.")}</p>
    {!joined?<button className='az-button az-primary' onClick={join}>{t("Join voice room")}</button>:<><p role='status'>{t('Connected to {{count}} peers',{count})}</p><div className='lab-actions'><button className='az-button' onClick={()=>{if(calling){session.current?.endCall();setCalling(false);}else void session.current?.startCall().then(()=>{setCalling(true);setMuted(false);}).catch(e=>setStatus(e.name==='NotAllowedError'?t("Microphone access was not allowed. Update your browser permission and retry."):e.message));}}>{calling?t("End call"):t("Start microphone call")}</button>{calling&&<button className='az-button' onClick={()=>{session.current?.mute(!muted);setMuted(!muted);}}>{muted?t("Unmute"):t("Mute")}</button>}<button className='az-button' disabled={!count||!window.MediaRecorder} onClick={()=>{if(recording){session.current?.stopRecording();setRecording(false);}else void session.current?.record().then(()=>{setRecording(true);recordTimer.current=setTimeout(()=>setRecording(false),15000);}).catch(e=>setStatus(e.message));}}>{recording?t("Stop and send"):t("Record voice message (up to 15 seconds)")}</button><button className='az-button' onClick={leave}>{t("Leave")}</button></div></>}
    {status&&<p role='status'>{status}</p>}{Object.entries(streams).map(([key,stream])=><RemoteAudio key={key} stream={stream}/>)}
    {messages.map(message=><section key={message.id}><strong>{message.name}</strong><audio controls src={message.url}/></section>)}
  </Modal></>;
}
