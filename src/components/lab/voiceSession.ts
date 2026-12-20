import {t} from '@/i18n';
import {peerSocket,cloudRuntime} from './cloudRuntime';
export interface VoiceMessage {id:string;name:string;url:string;}
export class VoiceSession {
  readonly id=crypto.randomUUID();
  private socket?:WebSocket;
  private peers=new Map<string,{pc:RTCPeerConnection;channel?:RTCDataChannel;candidates:RTCIceCandidateInit[];timer:ReturnType<typeof setTimeout>;name:string}>();
  private stream?:MediaStream;
  private recorder?:MediaRecorder;
  private recordingStream?:MediaStream;
  private recordingTimer?:ReturnType<typeof setTimeout>;
  private pending=new Map<string,{chunks:Uint8Array[];size:number;name:string;mime:string;created:number}>();
  private urls:string[]=[];
  private stopped=false;
  constructor(readonly projectId:string,private status:(message:string)=>void,private remote:(id:string,stream:MediaStream|null)=>void,private message:(value:VoiceMessage)=>void,private connected:(count:number)=>void){}
  connect(){
    const topic=`${this.projectId}-aztex-voice-v1`,ws=this.socket=new WebSocket(peerSocket('signal',this.projectId));
    ws.onopen=()=>{ws.send(JSON.stringify({type:'subscribe',topics:[topic]}));this.publish({type:'announce',from:this.id,name:cloudRuntime.user?.login||t("Teammate")});this.status(t("Connected to voice room; waiting for teammates."));};
    ws.onmessage=event=>{try{const value=JSON.parse(event.data);
      if(['access-revoked','access-unverified'].includes(value.type)){this.close();this.status(t("Repository access could not be verified. Voice has stopped."));return;}
      if(value.type==='peer-revoked'){for(const id of value.peers||[])this.remove(id);return;}
      if(value.type==='publish'&&value.topic===topic)void this.signal(value.data).catch(()=>this.status(t("Direct voice connection failed. Retry or use another calling tool.")));
    }catch{}};
    ws.onclose=()=>{if(!this.stopped){this.close();this.status(t("Voice disconnected. Report editing and Git backup are unaffected."));}};
  }
  private publish(data:unknown){if(this.socket?.readyState===WebSocket.OPEN)this.socket.send(JSON.stringify({type:'publish',topic:`${this.projectId}-aztex-voice-v1`,data}));}
  private count(){this.connected([...this.peers.values()].filter(p=>p.channel?.readyState==='open').length);}
  private create(id:string,name:string){
    if(this.peers.size>=5)throw new Error(t("This voice room has reached the supported participant limit."));
    const pc=new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'}]}),audio=pc.addTransceiver('audio',{direction:'sendrecv'});
    if(this.stream)void audio.sender.replaceTrack(this.stream.getAudioTracks()[0]);
    const peer={pc,candidates:[] as RTCIceCandidateInit[],name:name.slice(0,80),timer:setTimeout(()=>{if(pc.connectionState!=='connected'){this.status(t("This network could not establish a direct voice connection. Aztex provides no relay; use another calling tool."));this.remove(id);}},30000),channel:undefined as RTCDataChannel|undefined};
    this.peers.set(id,peer);
    pc.onicecandidate=e=>{if(e.candidate)this.publish({type:'signal',from:this.id,to:id,signal:{candidate:e.candidate.toJSON()}});};
    pc.ontrack=e=>this.remote(id,new MediaStream([e.track]));
    pc.onconnectionstatechange=()=>{if(pc.connectionState==='connected'){clearTimeout(peer.timer);this.status(t("Voice connected directly, without an Aztex relay."));}if(pc.connectionState==='failed')this.remove(id);this.count();};
    const attach=(channel:RTCDataChannel)=>{peer.channel=channel;channel.onopen=()=>this.count();channel.onclose=()=>this.count();channel.onmessage=event=>this.receiveMessage(id,event.data);};
    pc.ondatachannel=e=>attach(e.channel);
    if(this.id<id)attach(pc.createDataChannel('aztex-ephemeral-audio',{ordered:true}));
    return peer;
  }
  private async signal(data:any){
    if(this.stopped||!data||data.from===this.id||typeof data.from!=='string'||data.from.length>100||data.to&&data.to!==this.id)return;
    let peer=this.peers.get(data.from);
    if(data.type==='announce'&&!peer){peer=this.create(data.from,String(data.name||t("Teammate")));if(this.id<data.from){const offer=await peer.pc.createOffer();await peer.pc.setLocalDescription(offer);this.publish({type:'signal',from:this.id,to:data.from,signal:{description:peer.pc.localDescription}});}else this.publish({type:'announce',from:this.id,to:data.from,name:cloudRuntime.user?.login||t("Teammate")});}
    if(data.type!=='signal')return;
    if(!peer)peer=this.create(data.from,t("Teammate"));
    const signal=data.signal;if(!signal)return;
    if(signal.description){if(!['offer','answer'].includes(signal.description.type)||typeof signal.description.sdp!=='string')return;await peer.pc.setRemoteDescription(signal.description);for(const candidate of peer.candidates)await peer.pc.addIceCandidate(candidate);peer.candidates=[];if(signal.description.type==='offer'){await peer.pc.setLocalDescription(await peer.pc.createAnswer());this.publish({type:'signal',from:this.id,to:data.from,signal:{description:peer.pc.localDescription}});}}
    if(signal.candidate){if(peer.pc.remoteDescription)await peer.pc.addIceCandidate(signal.candidate);else if(peer.candidates.length<100)peer.candidates.push(signal.candidate);}
  }
  async startCall(){
    if(this.stopped)throw new Error(t("Rejoin the voice room first."));
    const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true},video:false});
    if(this.stopped){stream.getTracks().forEach(t=>t.stop());return;}
    this.stream?.getTracks().forEach(t=>t.stop());this.stream=stream;
    for(const {pc}of this.peers.values())await pc.getTransceivers().find(t=>t.receiver.track.kind==='audio')?.sender.replaceTrack(stream.getAudioTracks()[0]);
    this.status(t("Microphone enabled. Only connected teammates can hear you."));
  }
  mute(value:boolean){this.stream?.getAudioTracks().forEach(t=>t.enabled=!value);}
  endCall(){for(const {pc}of this.peers.values())void pc.getTransceivers().find(t=>t.receiver.track.kind==='audio')?.sender.replaceTrack(null);this.stream?.getTracks().forEach(t=>t.stop());this.stream=undefined;}
  async record(){
    if(![...this.peers.values()].some(p=>p.channel?.readyState==='open'))throw new Error(t("No teammate is connected to receive a voice message."));
    const stream=await navigator.mediaDevices.getUserMedia({audio:true,video:false});if(this.stopped){stream.getTracks().forEach(t=>t.stop());return;}
    this.recordingStream=stream;const chunks:Blob[]=[];let size=0;
    const mime=['audio/webm;codecs=opus','audio/mp4','audio/webm'].find(type=>MediaRecorder.isTypeSupported(type));
    const recorder=this.recorder=new MediaRecorder(stream,mime?{mimeType:mime}:undefined);
    recorder.ondataavailable=e=>{size+=e.data.size;if(size<=2*1048576)chunks.push(e.data);else this.stopRecording();};
    recorder.onstop=()=>{stream.getTracks().forEach(t=>t.stop());this.recordingStream=undefined;if(!this.stopped&&size<=2*1048576)void this.sendMessage(new Blob(chunks,{type:recorder.mimeType})).catch(()=>this.status(t("Voice message delivery did not finish. Please retry.")));};
    recorder.start(1000);this.recordingTimer=setTimeout(()=>this.stopRecording(),15000);
  }
  stopRecording(){clearTimeout(this.recordingTimer);if(this.recorder?.state==='recording')this.recorder.stop();}
  private async sendMessage(blob:Blob){
    const id=crypto.randomUUID(),bytes=new Uint8Array(await blob.arrayBuffer()),channels=[...this.peers.values()].map(p=>p.channel).filter(c=>c?.readyState==='open') as RTCDataChannel[];
    if(!bytes.length||bytes.length>2*1048576)return;
    for(const channel of channels){if(channel.bufferedAmount>2*1048576)continue;channel.send(JSON.stringify({type:'start',id,mime:blob.type}));for(let offset=0;offset<bytes.length;offset+=12288)channel.send(JSON.stringify({type:'chunk',id,data:btoa(String.fromCharCode(...bytes.subarray(offset,offset+12288)))}));channel.send(JSON.stringify({type:'end',id}));}
    this.addMessage(id,cloudRuntime.user?.login||t("Me"),blob);this.status(t("Voice message sent; it is not retained after refresh."));
  }
  private receiveMessage(peerId:string,raw:unknown){
    if(typeof raw!=='string'||raw.length>20000)return;
    for(const [key,value]of this.pending)if(Date.now()-value.created>30000)this.pending.delete(key);
    try{const value=JSON.parse(raw);if(typeof value.id!=='string'||value.id.length>50)return;const key=peerId+':'+value.id;
      if(value.type==='start'&&this.pending.size<20&&/^audio\/(webm|mp4|ogg)(;codecs=opus)?$/.test(value.mime))this.pending.set(key,{chunks:[],size:0,name:this.peers.get(peerId)?.name||t("Teammate"),mime:value.mime,created:Date.now()});
      const pending=this.pending.get(key);if(!pending)return;
      if(value.type==='chunk'&&typeof value.data==='string'){const bytes=Uint8Array.from(atob(value.data),c=>c.charCodeAt(0));pending.size+=bytes.length;if(pending.size>2*1048576){this.pending.delete(key);return;}pending.chunks.push(bytes);}
      if(value.type==='end'){this.pending.delete(key);if(pending.size)this.addMessage(value.id,pending.name,new Blob(pending.chunks as BlobPart[],{type:pending.mime}));}
    }catch{}
  }
  private addMessage(id:string,name:string,blob:Blob){const url=URL.createObjectURL(blob);this.urls.push(url);while(this.urls.length>10)URL.revokeObjectURL(this.urls.shift()!);this.message({id,name,url});}
  private remove(id:string){const peer=this.peers.get(id);if(peer){clearTimeout(peer.timer);peer.channel?.close();peer.pc.close();this.peers.delete(id);this.remote(id,null);this.count();}}
  close(){this.stopped=true;this.endCall();this.stopRecording();this.recordingStream?.getTracks().forEach(t=>t.stop());for(const id of [...this.peers.keys()])this.remove(id);this.socket?.close();this.pending.clear();this.urls.forEach(url=>URL.revokeObjectURL(url));this.urls=[];}
}
