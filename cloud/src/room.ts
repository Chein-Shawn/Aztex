import * as Y from 'yjs';
import * as sync from 'y-protocols/sync';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import {store} from './auth';
import {blobBody} from './blobStream';
import {checkRepo,gh,head,installationToken} from './github';
import {bytes64,HttpError,json,MAX_FILE,MAX_FILES,MAX_PROJECT,safePath,unbase64,type Env,type Login,type ReportConfig,type ReportFile} from './model';

type SocketData={kind:'doc'|'events';collection:string;session:string;user:string;awareness?:string};
const validCollection=(s:string)=>s==='chat'||/^yjs_(metadata|[a-zA-Z0-9_-]{1,100})$/.test(s);
const textFile=(p:string)=>/\.(tex|bib|sty|cls|txt|csv|md)$/i.test(p);
const RESERVED='.vocaldive/';

export class ReportRoom {
  private docs=new Map<string,Y.Doc>();
  private access=new Map<string,{until:number;valid:boolean}>();
  private token?:{value:string;until:number};
  private tokenPromise?:Promise<string>;
  private saving?:Promise<void>;
  private normalizingMetadata=false;
  private config?:ReportConfig & {initialized?:boolean;initOwner?:string;initUntil?:number};
  constructor(private ctx:DurableObjectState,private env:Env) {
    this.ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS config (id INTEGER PRIMARY KEY, value TEXT NOT NULL)');
    this.ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS files (path TEXT PRIMARY KEY, value TEXT NOT NULL)');
    this.ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS docs (name TEXT, seq INTEGER, state BLOB NOT NULL, PRIMARY KEY(name,seq))');
    this.ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS recovery (id TEXT PRIMARY KEY, value TEXT NOT NULL)');
    this.ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS recovery_parts (id TEXT, seq INTEGER, value TEXT NOT NULL, PRIMARY KEY(id,seq))');
    const row=this.ctx.storage.sql.exec<{value:string}>('SELECT value FROM config WHERE id=1').toArray()[0];
    if(row)this.config=JSON.parse(row.value);
  }
  private persistConfig() {
    this.ctx.storage.sql.exec('INSERT OR REPLACE INTO config VALUES(1,?)',JSON.stringify(this.config));
  }
  private files():ReportFile[] {return this.ctx.storage.sql.exec<{value:string}>('SELECT value FROM files ORDER BY path').toArray().map(r=>JSON.parse(r.value));}
  private file(path:string):ReportFile|undefined {const row=this.ctx.storage.sql.exec<{value:string}>('SELECT value FROM files WHERE path=?',path).toArray()[0];return row?JSON.parse(row.value):undefined;}
  private putFile(file:ReportFile) {this.ctx.storage.sql.exec('INSERT OR REPLACE INTO files VALUES(?,?)',file.path,JSON.stringify(file));}
  private states():string[] {return this.ctx.storage.sql.exec<{name:string}>('SELECT DISTINCT name FROM docs').toArray().map(r=>r.name);}
  private saveDoc(name:string,doc:Y.Doc) {
    const update=Y.encodeStateAsUpdate(doc);
    this.ctx.storage.transactionSync(()=>{
      this.ctx.storage.sql.exec('DELETE FROM docs WHERE name=?',name);
      for(let p=0;p<update.length;p+=262144)this.ctx.storage.sql.exec('INSERT INTO docs VALUES(?,?,?)',name,p/262144,update.slice(p,p+262144).buffer);
    });
  }
  private doc(name:string):Y.Doc {
    if(!validCollection(name))throw new HttpError(400,'Invalid document');
    const existing=this.docs.get(name);if(existing)return existing;
    const doc=new Y.Doc();
    const chunks=this.ctx.storage.sql.exec<{state:ArrayBuffer}>('SELECT state FROM docs WHERE name=? ORDER BY seq',name).toArray();
    if(chunks.length) {
      const size=chunks.reduce((n,c)=>n+c.state.byteLength,0),all=new Uint8Array(size);let offset=0;
      for(const c of chunks){all.set(new Uint8Array(c.state),offset);offset+=c.state.byteLength;}
      Y.applyUpdate(doc,all);
    }
    doc.on('update',(update:Uint8Array,origin:unknown)=>{
      if(name==='yjs_metadata'&&!this.normalizingMetadata) {
        const data=doc.getMap('data'),old=data.get('documents') as any[]|undefined;
        if(Array.isArray(old)) {
          const list=[...old],known=this.files().filter(file=>!file.deleted&&file.documentId);
          for(const file of known)if(!list.some(item=>item.id===file.documentId))list.push({id:file.documentId,name:`/${file.path}`,createdAt:Date.now()});
          if(list.length!==old.length){this.normalizingMetadata=true;try{data.set('documents',list);}finally{this.normalizingMetadata=false;}}
        }
      }
      this.saveDoc(name,doc);
      this.dirty();
      const out=encoding.createEncoder();encoding.writeVarUint(out,0);sync.writeUpdate(out,update);
      const bytes=encoding.toUint8Array(out);
      for(const socket of this.ctx.getWebSockets(`doc:${name}`))if(socket!==origin)try{socket.send(bytes);}catch{}
    });
    this.docs.set(name,doc);return doc;
  }
  private status() {
    const c=this.config!;
    return {id:c.id,repo:{id:c.repo.id,full_name:c.repo.full_name},initialized:Boolean(c.initialized),generation:c.generation,savedGeneration:c.savedGeneration,savedAt:c.savedAt||null,head:c.head,conflict:c.conflict||null,error:c.error||null,pending:c.generation!==c.savedGeneration};
  }
  private broadcast(type:string,detail:unknown={}) {
    const payload=JSON.stringify({type,detail,status:this.config?this.status():null});
    for(const ws of this.ctx.getWebSockets('events'))try{ws.send(payload);}catch{}
  }
  private dirty() {
    if(!this.config)return;
    this.config.generation++;this.config.error=undefined;this.persistConfig();
    this.ctx.waitUntil(this.schedule());
    this.broadcast('saved-locally');
  }
  private async schedule() {
    const old=await this.ctx.storage.getAlarm(),next=Date.now()+60000;
    if(!old || old>next)await this.ctx.storage.setAlarm(next);
  }
  private async githubToken():Promise<string> {
    if(this.token&&this.token.until>Date.now())return this.token.value;
    if(!this.tokenPromise)this.tokenPromise=installationToken(this.env,this.config!.installation).then(value=>{this.token={value,until:Date.now()+45*60000};return value;}).finally(()=>{this.tokenPromise=undefined;});
    return this.tokenPromise;
  }
  private async accessAllowed(sessionKey:string):Promise<boolean> {
    const cached=this.access.get(sessionKey);if(cached&&cached.until>Date.now())return cached.valid;
    let valid=false;
    try {const login=await store(this.env,'GET',`session:${sessionKey}`) as Login;await checkRepo(login.token,this.config!.repo.full_name);valid=true;}catch{}
    this.access.set(sessionKey,{until:Date.now()+60000,valid});return valid;
  }
  private async blob(token:string,sha:string):Promise<Uint8Array> {
    const data=await gh(token,`/repos/${this.config!.repo.full_name}/git/blobs/${sha}`);
    return unbase64(data.content);
  }
  private async createBlob(token:string,bytes:Uint8Array):Promise<string> {
    const data=await gh(token,`/repos/${this.config!.repo.full_name}/git/blobs`,{method:'POST',body:JSON.stringify({encoding:'base64',content:bytes64(bytes)})});return data.sha;
  }
  private async tree(token:string,commit:string):Promise<any[]> {
    const result=await gh(token,`/repos/${this.config!.repo.full_name}/git/trees/${commit}?recursive=1`);
    if(result.truncated || result.tree.length>3000)throw new HttpError(413,'Use a dedicated report repository with at most 500 report files');
    return result.tree;
  }
  private async bootstrap() {
    const c=this.config!,token=await this.githubToken();
    c.head=await head(token,c.repo);
    if(!c.head){
      // GitHub's Git Data API needs a first commit before it accepts new blobs.
      const first=await gh(token,`/repos/${c.repo.full_name}/contents/.vocaldive/README.md`,{method:'PUT',body:JSON.stringify({message:'Initialize private VocalDive report',content:bytes64(new TextEncoder().encode('Private LaTeX report managed by VocalDive Lab.\n')),branch:c.repo.default_branch||'main'})});
      c.head=first.commit.sha;this.persistConfig();return;
    }
    const tree=await this.tree(token,c.head);
    const manifestNode=tree.find(n=>n.path===`${RESERVED}project.json`);
    let manifest:any;
    if(manifestNode) {
      manifest=JSON.parse(new TextDecoder().decode(await this.blob(token,manifestNode.sha)));
      if(manifest.schema!==1 || manifest.id!==c.id || !Array.isArray(manifest.files))throw new HttpError(409,'Unsupported VocalDive project metadata');
    }
    let size=0,count=0;
    for(const node of tree) {
      if(node.type!=='blob')continue;
      if(node.path.startsWith(RESERVED)) {
        const m=node.path.match(/^\.vocaldive\/state\/(chat|yjs_[a-zA-Z0-9_-]+)\.bin$/);
        if(m&&manifest){if(node.size>8*1024*1024)throw new HttpError(413,'Document state too large');const bytes=await this.blob(token,node.sha);Y.applyUpdate(this.doc(m[1]),bytes);}
        continue;
      }
      if(node.path.startsWith('.'))continue;
      const p=safePath(node.path);
      if(node.size>MAX_FILE || (size+=node.size)>MAX_PROJECT || ++count>MAX_FILES)throw new HttpError(413,'Report exceeds the free-service project limit');
      const previous=manifest?.files.find((f:ReportFile)=>f.path===p);
      this.putFile({path:p,sha:node.sha,size:node.size,documentId:previous?.documentId,mimeType:previous?.mimeType,lastModified:Date.now()});
    }
    c.initialized=Boolean(manifest);
    // Restoring persisted CRDT state is not a new user edit.
    c.savedGeneration=c.generation;this.persistConfig();
  }
  async fetch(request:Request):Promise<Response> {
    try {
      const url=new URL(request.url),path=url.pathname;
      if(path==='/open' && request.method==='POST') {
        return await this.ctx.blockConcurrencyWhile(async()=>{
        const input=await request.json() as any;
        if(!this.config) {
          this.config={...input,head:null,generation:0,savedGeneration:0,initialized:false};
          this.persistConfig();
          try{await this.bootstrap();}catch(error){this.config=undefined;this.ctx.storage.sql.exec('DELETE FROM config');throw error;}
        } else {
          if(this.config.repo.id!==input.repo.id)throw new HttpError(409,'Repository mismatch');
          this.config.repo=input.repo;this.config.installation=input.installation;this.persistConfig();
        }
        return json(this.status());
        });
      }
      if(path==='/info')return this.config?json({repo:this.config.repo}):json({error:'Not found'},404);
      if(path==='/external') {
        if(!this.config)return json({ok:true});
        const {after,ref}=await request.json() as {after:string;ref:string};
        if(ref!==`refs/heads/${this.config.repo.default_branch}` || after===this.config.head || after===this.config.pendingHead)return json({ok:true});
        if(!/^[0-9a-f]{40}$/.test(after))return json({ok:true});
        this.config.conflict=after;this.persistConfig();this.broadcast('external-change');
        return json({ok:true});
      }
      if(!this.config)throw new HttpError(404,'Report unavailable');
      if(path==='/status')return json(this.status());
      const sessionKey=request.headers.get('X-User-Session')||'';
      if(path==='/initialize' && request.method==='POST') {
        if(this.config.initialized)return json({claimed:false,initialized:true});
        if(this.config.initOwner && this.config.initOwner!==sessionKey && (this.config.initUntil||0)>Date.now())throw new HttpError(409,'Another member is preparing this report. Retry shortly.');
        this.config.initOwner=sessionKey;this.config.initUntil=Date.now()+15*60000;this.persistConfig();return json({claimed:true});
      }
      if(path==='/ready' && request.method==='POST') {
        if(!this.config.initialized && this.config.initOwner!==sessionKey)throw new HttpError(403,'Initialization belongs to another member');
        this.config.initialized=true;this.config.initOwner=undefined;this.config.initUntil=undefined;this.dirty();this.broadcast('files');return json(this.status());
      }
      if(path.startsWith('/state/')) {
        const name=path.slice(7);if(!validCollection(name))throw new HttpError(400,'Invalid document');
        if(request.method==='PUT') {const bytes=new Uint8Array(await request.arrayBuffer());if(bytes.length>8*1024*1024)throw new HttpError(413,'Document too large');Y.applyUpdate(this.doc(name),bytes);return json({ok:true});}
        return new Response(Y.encodeStateAsUpdate(this.doc(name)),{headers:{'Content-Type':'application/octet-stream','Cache-Control':'no-store'}});
      }
      if(path==='/states')return json({collections:this.states()});
      if(path==='/link'&&request.method==='POST')return this.ctx.blockConcurrencyWhile(async()=>{
        const input=await request.json() as {path:string};
        const name=safePath(input.path),file=this.file(name);
        if(!file||file.deleted||!textFile(name))throw new HttpError(400,'Choose an existing text file');
        if(!file.documentId) {
          file.documentId=crypto.randomUUID();
          const content=new TextDecoder().decode(await this.blob(await this.githubToken(),file.sha));
          this.doc(`yjs_${file.documentId}`).getText('codemirror').insert(0,content);
          this.putFile(file);
          const data=this.doc('yjs_metadata').getMap('data');
          const documents=(data.get('documents') as any[]||[]).filter(d=>d.name!==`/${name}`);
          data.set('documents',[...documents,{id:file.documentId,name:`/${name}`,createdAt:Date.now()}]);
          this.dirty();this.broadcast('files');
        }
        return json({documentId:file.documentId,state:bytes64(Y.encodeStateAsUpdate(this.doc(`yjs_${file.documentId}`)))});
      });
      if(path==='/files')return json({files:this.files()});
      if(path.startsWith('/files/')) {
        const name=safePath(decodeURIComponent(path.slice(7))),existing=this.file(name);
        if(request.method==='GET') {
          if(!existing||existing.deleted)throw new HttpError(404,'File not found');
          if(existing.documentId)return new Response(this.doc(`yjs_${existing.documentId}`).getText('codemirror').toString(),{headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','ETag':existing.sha}});
          const response=await fetch(`https://api.github.com/repos/${this.config.repo.full_name}/git/blobs/${existing.sha}`,{headers:{Authorization:`Bearer ${await this.githubToken()}`,Accept:'application/vnd.github.raw+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'VocalDive-Lab'}});
          if(!response.ok)throw new HttpError(502,'Could not download the report file from GitHub');
          return new Response(response.body,{headers:{'Content-Type':'application/octet-stream','Cache-Control':'no-store','ETag':existing.sha}});
        }
        if(!this.config.initialized && this.config.initOwner!==sessionKey)throw new HttpError(403,'Another member is preparing the report');
        const expected=request.headers.get('If-Match');
        if((existing?.sha||'new')!==expected)throw new HttpError(409,'This file changed on another device. Review both versions before replacing it.');
        if(request.method==='DELETE') {
          if(existing){this.putFile({...existing,deleted:true,lastModified:Date.now()});this.dirty();this.broadcast('files',{path:name});}return json({ok:true});
        }
        if(request.method!=='PUT')throw new HttpError(405,'Method not allowed');
        const declared=Number(request.headers.get('Content-Length')||0);if(declared>MAX_FILE)throw new HttpError(413,'File exceeds 25 MiB');
        const files=this.files().filter(f=>f.path!==name&&!f.deleted);
        const currentSize=files.reduce((n,f)=>n+f.size,0);
        if(files.length>=MAX_FILES || currentSize+declared>MAX_PROJECT)throw new HttpError(413,'Project exceeds 100 MiB or 500 files');
        const meta=JSON.parse(request.headers.get('X-File-Meta')||'{}');
        if(meta.documentId && !/^[a-zA-Z0-9_-]{1,100}$/.test(meta.documentId))throw new HttpError(400,'Invalid document link');
        const upload=blobBody(request);
        const created=await gh(await this.githubToken(),`/repos/${this.config.repo.full_name}/git/blobs`,{method:'POST',body:upload.body});
        if(currentSize+upload.size()>MAX_PROJECT)throw new HttpError(413,'Project exceeds 100 MiB');
        const sha=created.sha;
        // Recheck after network I/O: a concurrent upload must not overwrite a newer file.
        if((this.file(name)?.sha||'new')!==expected)throw new HttpError(409,'Concurrent file change. Review before retrying.');
        const file:ReportFile={path:name,sha,size:upload.size(),documentId:meta.documentId,mimeType:meta.mimeType,lastModified:Date.now()};
        this.putFile(file);this.dirty();this.broadcast('files',{path:name});return json(file);
      }
      if(path==='/backup' && request.method==='POST'){await this.backup();return json(this.status());}
      if(path==='/recoveries')return json({snapshots:this.ctx.storage.sql.exec<{id:string;value:string}>('SELECT id,value FROM recovery ORDER BY rowid DESC').toArray().map(row=>({id:row.id,...JSON.parse(row.value)}))});
      if(path.startsWith('/recovery/')) {
        const id=path.slice(10);
        if(!/^[0-9a-f-]{36}$/.test(id))throw new HttpError(400,'Invalid snapshot');
        const parts=this.ctx.storage.sql.exec<{value:string}>('SELECT value FROM recovery_parts WHERE id=? ORDER BY seq',id).toArray();
        if(!parts.length)throw new HttpError(404,'Snapshot not found');
        return new Response(parts.map(part=>part.value).join(''),{headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
      }
      if(path==='/patch' && request.method==='POST')return json(await this.patch(await request.json() as any));
      if(path==='/review')return json(await this.review());
      if(path==='/resolve' && request.method==='POST')return json(await this.resolve(await request.json() as any));
      if(path==='/events' || path.startsWith('/ws/')) {
        if(request.headers.get('Upgrade')!=='websocket')throw new HttpError(426,'WebSocket required');
        const collection=path==='/events'?'':decodeURIComponent(path.slice(4));
        if(collection&&!validCollection(collection))throw new HttpError(400,'Invalid document');
        if(this.ctx.getWebSockets().length>=64)throw new HttpError(429,'Too many report connections');
        const pair=new WebSocketPair(),[client,server]=Object.values(pair);
        const data:SocketData={kind:collection?'doc':'events',collection,session:sessionKey,user:request.headers.get('X-GitHub-User')||''};
        this.ctx.acceptWebSocket(server,[collection?`doc:${collection}`:'events']);server.serializeAttachment(data);
        if(collection) {
          const out=encoding.createEncoder();encoding.writeVarUint(out,0);sync.writeSyncStep1(out,this.doc(collection));server.send(encoding.toUint8Array(out));
          for(const peer of this.ctx.getWebSockets(`doc:${collection}`)){const old=peer.deserializeAttachment() as SocketData;if(old.awareness)server.send(unbase64(old.awareness));}
        }else server.send(JSON.stringify({type:'status',status:this.status()}));
        await this.schedule();
        return new Response(null,{status:101,webSocket:client});
      }
      throw new HttpError(404,'Not found');
    }catch(error){return json({error:error instanceof HttpError?error.message:'Report operation failed'},error instanceof HttpError?error.status:500);}
  }
  async webSocketMessage(socket:WebSocket,message:string|ArrayBuffer):Promise<void> {
    const data=socket.deserializeAttachment() as SocketData;
    if(!await this.accessAllowed(data.session)){socket.close(1008,'GitHub access expired');return;}
    if(data.kind==='events')return;
    if(typeof message==='string'||message.byteLength>1024*1024){socket.close(1009,'Message too large');return;}
    try {
      const bytes=new Uint8Array(message),decoder=decoding.createDecoder(bytes),type=decoding.readVarUint(decoder);
      if(type===0) {
        const doc=this.doc(data.collection);
        const probe=new Y.Doc();Y.applyUpdate(probe,Y.encodeStateAsUpdate(doc));
        const test=decoding.createDecoder(bytes);decoding.readVarUint(test);
        sync.readSyncMessage(test,encoding.createEncoder(),probe,null);
        const size=Y.encodeStateAsUpdate(probe).length;probe.destroy();
        if(size>8*1024*1024){socket.close(1009,'Document too large');return;}
        const out=encoding.createEncoder();encoding.writeVarUint(out,0);
        sync.readSyncMessage(decoder,out,doc,socket);
        if(encoding.length(out)>1)socket.send(encoding.toUint8Array(out));
      } else if(type===1) {
        if(bytes.length>8192)return;
        data.awareness=bytes64(bytes);socket.serializeAttachment(data);
        for(const peer of this.ctx.getWebSockets(`doc:${data.collection}`))if(peer!==socket)peer.send(bytes);
      } else if(type===3) {
        for(const peer of this.ctx.getWebSockets(`doc:${data.collection}`)){const old=peer.deserializeAttachment() as SocketData;if(old.awareness)socket.send(unbase64(old.awareness));}
      }
    }catch{socket.close(1008,'Invalid collaboration message');}
  }
  webSocketClose(socket:WebSocket,code:number,reason:string) {try{socket.close(code,reason);}catch{socket.close();}}
  webSocketError(socket:WebSocket) {try{socket.close(1011,'Connection interrupted');}catch{}}
  private async backup() {
    if(this.saving)return this.saving;
    this.saving=this.performBackup().finally(()=>{this.saving=undefined;});return this.saving;
  }
  private async performBackup() {
    const c=this.config!;
    if(!c.initialized || c.generation===c.savedGeneration || c.conflict)return;
    const generation=c.generation,files=this.files();
    const names=this.states();
    if(files.some(f=>!f.deleted&&f.documentId&&!names.includes(`yjs_${f.documentId}`)))throw new HttpError(409,'Waiting for the shared document to synchronize before backup');
    // Freeze one coherent shared revision before any network awaits.
    const frozenStates=new Map(this.states().map(name=>[name,Y.encodeStateAsUpdate(this.doc(name))]));
    const frozenTexts=new Map(files.filter(f=>f.documentId).map(f=>[f.path,this.doc(`yjs_${f.documentId}`).getText('codemirror').toString()]));
    const token=await this.githubToken();
    const remote=await head(token,c.repo);
    if(remote!==c.head){c.conflict=remote||'deleted';this.persistConfig();this.broadcast('external-change');return;}
    const entries:any[]=[];
    for(const file of files) {
      if(file.deleted){entries.push({path:file.path,mode:'100644',type:'blob',sha:null});continue;}
      let sha=file.sha;
      if(file.documentId) {
        const text=frozenTexts.get(file.path)!;
        sha=await this.createBlob(token,new TextEncoder().encode(text));
      }
      entries.push({path:file.path,mode:'100644',type:'blob',sha});
    }
    for(const [name,state] of frozenStates) {
      const sha=await this.createBlob(token,state);
      entries.push({path:`${RESERVED}state/${name}.bin`,mode:'100644',type:'blob',sha});
    }
    const manifest=JSON.stringify({schema:1,id:c.id,files:files.filter(f=>!f.deleted).map(({sha,...f})=>f)},null,2);
    entries.push({path:`${RESERVED}project.json`,mode:'100644',type:'blob',sha:await this.createBlob(token,new TextEncoder().encode(manifest))});
    const base=remote?await gh(token,`/repos/${c.repo.full_name}/git/commits/${remote}`):null;
    const tree=await gh(token,`/repos/${c.repo.full_name}/git/trees`,{method:'POST',body:JSON.stringify({...(base?{base_tree:base.tree.sha}:{}),tree:entries})});
    const commit=await gh(token,`/repos/${c.repo.full_name}/git/commits`,{method:'POST',body:JSON.stringify({message:'VocalDive: automatically save shared report',tree:tree.sha,parents:remote?[remote]:[]})});
    c.pendingHead=commit.sha;this.persistConfig();
    try {
      if(remote)await gh(token,`/repos/${c.repo.full_name}/git/refs/heads/${encodeURIComponent(c.repo.default_branch||'main')}`,{method:'PATCH',body:JSON.stringify({sha:commit.sha,force:false})});
      else await gh(token,`/repos/${c.repo.full_name}/git/refs`,{method:'POST',body:JSON.stringify({ref:`refs/heads/${c.repo.default_branch||'main'}`,sha:commit.sha})});
    }catch(error){c.pendingHead=undefined;c.conflict=await head(token,c.repo)||'deleted';this.persistConfig();this.broadcast('external-change');throw error;}
    c.head=commit.sha;c.pendingHead=undefined;c.savedGeneration=generation;c.savedAt=Date.now();c.error=undefined;this.persistConfig();this.broadcast('backup');
    if(c.generation!==generation)await this.schedule();
  }
  private async review() {
    const c=this.config!;if(!c.conflict) return {files:[],generation:c.generation};
    if(c.conflict==='deleted')throw new HttpError(409,'The GitHub branch was deleted. Restore it before continuing.');
    const generation=c.generation,remoteHead=c.conflict,baseHead=c.head;
    const localFiles=this.files(),localTexts=new Map(localFiles.filter(file=>file.documentId).map(file=>[file.path,this.doc(`yjs_${file.documentId}`).getText('codemirror').toString()]));
    const token=await this.githubToken(),remoteTree=await this.tree(token,remoteHead);
    const oldTree=baseHead?await this.tree(token,baseHead):[];
    const paths=new Set([...remoteTree,...oldTree].filter(n=>n.type==='blob'&&!n.path.startsWith('.')).map(n=>n.path));
    const files:any[]=[];
    for(const path of paths) {
      const before=oldTree.find(n=>n.path===path),after=remoteTree.find(n=>n.path===path);
      if(before?.sha===after?.sha)continue;
      safePath(path);
      const local=localFiles.find(file=>file.path===path);
      const isText=textFile(path)&&(before?.size||0)<512000&&(after?.size||0)<512000;
      files.push({path,binary:!isText,deleted:!after,remoteSha:after?.sha||null,remoteSize:after?.size||0,
        base:isText&&before?new TextDecoder().decode(await this.blob(token,before.sha)):'',
        ours:isText&&local&&!local.deleted?(local.documentId?localTexts.get(path):new TextDecoder().decode(await this.blob(token,local.sha))):'',
        theirs:isText&&after?new TextDecoder().decode(await this.blob(token,after.sha)):''});
    }
    return {generation,remoteHead,files};
  }
  private async patch(input:{edits:Array<{path:string;base:string;content:string}>}) {
    if(!Array.isArray(input.edits)||!input.edits.length||input.edits.length>20||new Set(input.edits.map(e=>e.path)).size!==input.edits.length)throw new HttpError(400,'Choose 1–20 distinct file edits');
    const prepared:Array<{edit:{path:string;base:string;content:string};file:ReportFile;sha:string}>=[];
    let size=0;const token=await this.githubToken();
    for(const edit of input.edits) {
      safePath(edit.path);
      if(!textFile(edit.path)||typeof edit.base!=='string'||typeof edit.content!=='string'||(size+=new TextEncoder().encode(edit.content).length)>5*1024*1024)throw new HttpError(400,'Invalid source edit');
      const file=this.file(edit.path);
      if(!file||file.deleted)throw new HttpError(409,'A file was removed during review');
      const current=file.documentId?this.doc(`yjs_${file.documentId}`).getText('codemirror').toString():new TextDecoder().decode(await this.blob(token,file.sha));
      if(current!==edit.base)throw new HttpError(409,'A collaborator changed this file. Compare the latest text before applying the proposal.');
      const sha=file.documentId?file.sha:await this.createBlob(token,new TextEncoder().encode(edit.content));
      prepared.push({edit,file,sha});
    }
    for(const {edit,file} of prepared) {
      const latest=this.file(edit.path);
      if(!latest||latest.sha!==file.sha||latest.documentId!==file.documentId||latest.deleted||(file.documentId&&this.doc(`yjs_${file.documentId}`).getText('codemirror').toString()!==edit.base))throw new HttpError(409,'The shared report changed during review. Compare the latest text first.');
    }
    const recoveryId=this.saveRecovery();
    // No asynchronous gap between the final checks and the complete shared edit.
    for(const {edit,file,sha} of prepared) {
      if(file.documentId){const doc=this.doc(`yjs_${file.documentId}`),text=doc.getText('codemirror');doc.transact(()=>{text.delete(0,text.length);text.insert(0,edit.content);});}
      else this.putFile({...file,sha,size:new TextEncoder().encode(edit.content).length,lastModified:Date.now()});
    }
    this.dirty();this.broadcast('files');return {...this.status(),recoveryId};
  }
  private async resolve(input:{generation:number;remoteHead:string;decisions:Array<{path:string;action:'keep'|'incoming'|'merge';content?:string}>}) {
    const c=this.config!;
    if(c.generation!==input.generation || c.conflict!==input.remoteHead)throw new HttpError(409,'The report changed during review. Refresh the comparison.');
    const token=await this.githubToken();
    if(await head(token,c.repo)!==input.remoteHead)throw new HttpError(409,'GitHub changed again. Refresh the comparison.');
    const review=await this.review();
    if(input.decisions.length!==review.files.length || new Set(input.decisions.map(d=>d.path)).size!==input.decisions.length || review.files.some(f=>!input.decisions.some(d=>d.path===f.path)))throw new HttpError(400,'Review every changed file before integrating');
    const prepared:any[]=[];
    for(const decision of input.decisions) {
      const source=review.files.find(f=>f.path===decision.path),file=this.file(decision.path);
      if(!['keep','incoming','merge'].includes(decision.action))throw new HttpError(400,'Invalid review decision');
      if(decision.action==='keep')continue;
      if(decision.action==='merge'&&(source.binary||typeof decision.content!=='string'||new TextEncoder().encode(decision.content).length>MAX_FILE))throw new HttpError(400,'Invalid merged text');
      const content=decision.action==='merge'?decision.content:source.theirs;
      const sha=decision.action==='merge'?await this.createBlob(token,new TextEncoder().encode(content!)):source.remoteSha;
      prepared.push({decision,source,file,content,sha});
    }
    // Reject stale decisions after all asynchronous GitHub reads/uploads.
    if(c.generation!==input.generation||c.conflict!==input.remoteHead)throw new HttpError(409,'The shared report changed. Review the latest version.');
    const recoveryId=this.saveRecovery();
    for(const {decision,source,file,content,sha} of prepared) {
      if(!sha){if(file)this.putFile({...file,deleted:true,lastModified:Date.now()});continue;}
      if(file?.documentId&&!source.binary) {
        const doc=this.doc(`yjs_${file.documentId}`),text=doc.getText('codemirror');doc.transact(()=>{text.delete(0,text.length);text.insert(0,content);});
      }
      this.putFile({...file,path:decision.path,sha,size:source.binary?source.remoteSize:new TextEncoder().encode(content||'').length,lastModified:Date.now(),deleted:false});
    }
    c.head=input.remoteHead;c.conflict=undefined;this.dirty();this.broadcast('files');await this.backup();return {...this.status(),recoveryId};
  }
  private saveRecovery():string {
    const id=crypto.randomUUID(),at=Date.now();
    const value=JSON.stringify({at,files:this.files(),states:Object.fromEntries(this.states().map(name=>[name,bytes64(Y.encodeStateAsUpdate(this.doc(name)))]))});
    this.ctx.storage.transactionSync(()=>{
      this.ctx.storage.sql.exec('INSERT INTO recovery VALUES(?,?)',id,JSON.stringify({at}));
      for(let p=0;p<value.length;p+=131072)this.ctx.storage.sql.exec('INSERT INTO recovery_parts VALUES(?,?,?)',id,p/131072,value.slice(p,p+131072));
      this.ctx.storage.sql.exec('DELETE FROM recovery WHERE rowid NOT IN (SELECT rowid FROM recovery ORDER BY rowid DESC LIMIT 5)');
      this.ctx.storage.sql.exec('DELETE FROM recovery_parts WHERE id NOT IN (SELECT id FROM recovery)');
    });
    return id;
  }
  async alarm():Promise<void> {
    if(!this.config)return;
    this.access.clear();
    const sessions=new Set(this.ctx.getWebSockets().map(s=>(s.deserializeAttachment() as SocketData).session));
    for(const key of sessions)if(!await this.accessAllowed(key))for(const socket of this.ctx.getWebSockets())if((socket.deserializeAttachment() as SocketData).session===key)socket.close(1008,'GitHub permission changed');
    try{await this.backup();}catch(error){this.config.error=error instanceof HttpError?error.message:'Automatic backup failed; edits remain in the shared workspace';this.persistConfig();this.broadcast('backup-error');}
    if(this.ctx.getWebSockets().length || (this.config.generation!==this.config.savedGeneration&&!this.config.conflict))await this.schedule();
  }
}
