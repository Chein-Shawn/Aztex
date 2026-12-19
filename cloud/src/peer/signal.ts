import {gh,installationToken} from '../github';
import {json} from '../model';
import type {PeerEnv} from './index';
interface Connection {
  id:string;repo:{id:number;full_name:string;branch:string};installation:number;
  user:{id:string;login:string};kind:'signal'|'events';topics:string[];peers:Record<string,string>;
}
// Only SDP/ICE connection messages and small status notifications pass here.
// There are no Yjs documents, file contents or user tokens in this object.
export class SignalHub {
  private metadataToken?:{value:string;expires:number};
  constructor(private ctx:DurableObjectState,private env:PeerEnv) {
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"type":"ping"}','{"type":"pong"}'));
  }
  private broadcast(message:unknown,except?:WebSocket) {
    const bytes=JSON.stringify(message);for(const socket of this.ctx.getWebSockets())if(socket!==except)try{socket.send(bytes);}catch{}
  }
  async fetch(request:Request):Promise<Response> {
    const path=new URL(request.url).pathname;
    if(path==='/notify') {
      const message=await request.json();
      this.broadcast(message);return json({ok:true});
    }
    if(path!=='/connect'||request.headers.get('Upgrade')!=='websocket')return json({error:'Not found'},404);
    const input=JSON.parse(request.headers.get('X-Connection')||'null') as Connection;
    if(!input?.repo?.id||!input.user?.id||this.ctx.getWebSockets().length>=64)return json({error:'Connection unavailable'},429);
    const [client,server]=Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server,[input.kind]);server.serializeAttachment({...input,topics:[],peers:{}});
    server.send(JSON.stringify({type:'connected',storesReports:false}));
    this.ctx.waitUntil(this.schedule());
    return new Response(null,{status:101,webSocket:client});
  }
  async webSocketMessage(socket:WebSocket,raw:string|ArrayBuffer):Promise<void> {
    if(typeof raw!=='string'||raw.length>65536){socket.close(1009,'Signaling message too large');return;}
    const connection=socket.deserializeAttachment() as Connection;
    let message:any;try{message=JSON.parse(raw);}catch{socket.close(1008,'Invalid message');return;}
    if(message.type==='ping'){socket.send('{"type":"pong"}');return;}
    if(connection.kind!=='signal')return;
    const validTopic=(topic:unknown)=>typeof topic==='string'&&topic.startsWith(`${connection.id}-`)&&topic.length<200;
    if(message.type==='subscribe'||message.type==='unsubscribe') {
      const topics=Array.isArray(message.topics)?message.topics.filter(validTopic).slice(0,64):[];
      connection.topics=message.type==='subscribe'?Array.from(new Set([...connection.topics,...topics])).slice(0,64):connection.topics.filter(topic=>!topics.includes(topic));
      socket.serializeAttachment(connection);return;
    }
    if(message.type!=='publish'||!validTopic(message.topic)||!connection.topics.includes(message.topic))return;
    const data=message.data;
    if(!data||!['announce','signal'].includes(data.type)||typeof data.from!=='string'||data.from.length>100)return;
    if(connection.peers[message.topic]&&connection.peers[message.topic]!==data.from)return;
    for(const other of this.ctx.getWebSockets('signal')) {
      if(other===socket)continue;
      const peer=other.deserializeAttachment() as Connection;
      if(peer.peers[message.topic]===data.from){socket.close(1008,'Peer identity already in use');return;}
    }
    connection.peers[message.topic]=data.from;socket.serializeAttachment(connection);
    for(const other of this.ctx.getWebSockets('signal'))if(other!==socket&&(other.deserializeAttachment() as Connection).topics.includes(message.topic))try{other.send(JSON.stringify({type:'publish',topic:message.topic,data}));}catch{}
  }
  private async schedule(){if(!await this.ctx.storage.getAlarm())await this.ctx.storage.setAlarm(Date.now()+5*60000);}
  async alarm():Promise<void> {
    const sockets=this.ctx.getWebSockets();if(!sockets.length)return;
    const first=sockets[0].deserializeAttachment() as Connection;
    try {
      if(!this.metadataToken||this.metadataToken.expires<Date.now())this.metadataToken={value:await installationToken(this.env,first.installation,first.repo.id),expires:Date.now()+45*60000};
      const users=new Map(sockets.map(socket=>{const data=socket.deserializeAttachment() as Connection;return [data.user.id,data];}));
      for(const [id,user]of users) {
        let allowed=false;
        try{const result=await gh(this.metadataToken.value,`/repos/${first.repo.full_name}/collaborators/${encodeURIComponent(user.user.login)}/permission`);allowed=['admin','write','maintain'].includes(result.permission);}catch{}
        if(allowed)continue;
        const revoked:string[]=[];
        for(const socket of sockets){const data=socket.deserializeAttachment() as Connection;if(data.user.id===id){revoked.push(...Object.values(data.peers));try{socket.send(JSON.stringify({type:'access-revoked'}));socket.close(1008,'Repository permission changed');}catch{}}}
        this.broadcast({type:'peer-revoked',peers:revoked});
      }
    }catch {
      // Stop collaboration if GitHub cannot confirm membership; keep local browser copies.
      for(const socket of sockets)try{socket.send(JSON.stringify({type:'access-unverified'}));socket.close(1013,'Could not verify repository permissions');}catch{}
    }
    if(this.ctx.getWebSockets().length)await this.ctx.storage.setAlarm(Date.now()+5*60000);
  }
  webSocketClose(socket:WebSocket,code:number,reason:string){try{socket.close(code,reason);}catch{}}
  webSocketError(socket:WebSocket){try{socket.close(1011,'Connection interrupted');}catch{}}
}
