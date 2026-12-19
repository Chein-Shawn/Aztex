// Reports and Yjs recovery snapshots go directly from this browser to the user's GitHub.
// The operator's Worker never receives source text, assets or document updates.
import * as Y from 'yjs';
import {IndexeddbPersistence} from 'y-indexeddb';
import {fileStoreService,fileStorageEventEmitter} from '../../services/FileStoreService';
import {authService} from '../../services/AuthService';
import {collabService} from '../../services/CollabService';
import type {FileNode} from '../../types/files';
import type {CloudFile,CloudStatus} from './cloudProjects';
import {seedReport} from './reportStarter';
import {CloudError,cloudRuntime,repositoryKey,setProjectTransport} from './cloudRuntime';
import {github,bytes64,from64,digest} from './githubClient';
import {reportTitle} from './repositoryService';
import {ReportSetupError,waitForLocalStorage,type ReportProgress,type ReportProgressListener} from './reportProgress';
import {isReportPath,projectId,remoteChanges,assertReviewFresh,type Tree} from './gitProtocol';

interface Repo{id:number;full_name:string;name?:string;description?:string|null;default_branch:string;private:boolean;permissions?:{push?:boolean};}
interface Entry extends CloudFile{sourceHash:string;}
interface Manifest{schema:2;savedAt:number;fingerprint:string;files:Entry[];states:Record<string,string>;}
interface Snapshot{files:Entry[];fingerprint:string;}
interface ReviewFile{path:string;binary:boolean;deleted:boolean;base:string;ours:string;theirs:string;}
interface Comparison{generation:number;remoteHead:string;fingerprint:string;files:ReviewFile[];tree:Tree;}
const MANIFEST='.vocaldive/project.json',LOCK='.vocaldive/initializing.json';
const textPath=(p:string)=>/\.(tex|bib|sty|cls|txt|csv|md)$/i.test(p);
const bytes=(f:FileNode)=>typeof f.content==='string'?new TextEncoder().encode(f.content):new Uint8Array(f.content||new ArrayBuffer(0));
const encode=(value:unknown)=>new TextEncoder().encode(JSON.stringify(value));
const stable=(value:any):any=>Array.isArray(value)?value.map(stable):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(k=>[k,stable(value[k])])):value;
const sessions=new Map<string,PeerReport>();
const openingTasks=new Map<string,Promise<CloudStatus>>();
export const peerReport=(id:string)=>{const report=sessions.get(id);if(!report)throw new Error('Open the repository from your report list first.');return report;};
export const peerStatusEvent='aztex-peer-status';

export class PeerReport{
  readonly id:string;
  manifest?:Manifest;
  head:string|null=null;
  tree:Tree={};
  conflict:string|null=null;
  error:string|null=null;
  generation=0;
  pending=true;
  saving=false;
  syncing=false;
  closed=false;
  private docs=new Map<string,{doc:Y.Doc;release:()=>void}>();
  private loadingDocs=new Map<string,Promise<Y.Doc>>();
  private blobCache=new Map<string,{sha:string;bytes:Uint8Array}>();
  private sourceBlobs=new Map<string,string>();
  private treeIds=new Map<string,string>();
  private review?:Comparison;
  private backupTask?:Promise<CloudStatus>;
  private scanTask?:Promise<void>;
  private initialized=false;
  private checking?:Promise<string[]>;
  private onMutation=()=>{this.generation++;this.pending=true;this.emit();};
  progressState:ReportProgress={stage:'inspect'};
  constructor(readonly repo:Repo,private onProgress?:ReportProgressListener){this.id=projectId(repo.id);}
  progress=(value:ReportProgress)=>{this.progressState=value;this.onProgress?.(value);};
  get base(){return `/repos/${this.repo.full_name}`;}
  get files(){return this.metadata.getMap<Entry>('cloudFiles');}
  get metadata(){return this.docs.get('yjs_metadata')!.doc;}
  get provider(){return collabService.getDocContainer(this.id,'yjs_metadata')?.provider;}
  get leader(){const awareness=this.provider?.awareness;if(!awareness)return false;const writers=[...awareness.getStates()].filter(([,state])=>state.aztexBackup===this.id).map(([id])=>id);return Math.min(...writers)===awareness.clientID;}
  status():CloudStatus{return {id:this.id,repo:this.repo,initialized:this.initialized,generation:this.generation,savedGeneration:!this.pending?this.generation:-1,savedAt:this.manifest?.savedAt||null,head:this.head,conflict:this.conflict,error:this.error,pending:this.pending,saving:this.saving,leader:this.leader};}
  emit(){window.dispatchEvent(new CustomEvent(peerStatusEvent,{detail:this.status()}));}
  async doc(name:string){
    if(this.docs.has(name))return this.docs.get(name)!.doc;
    if(this.loadingDocs.has(name))return this.loadingDocs.get(name)!;
    const task=this.loadDoc(name).finally(()=>this.loadingDocs.delete(name));this.loadingDocs.set(name,task);return task;
  }
  private async loadDoc(name:string){
    const {doc}=collabService.connect(this.id,name);
    const persistence=collabService.getDocContainer(this.id,name)?.persistence;
    if(persistence){try{await waitForLocalStorage(persistence.whenSynced);}catch(error){collabService.disconnect(this.id,name);throw error;}}
    if(this.closed){collabService.disconnect(this.id,name);throw new Error('Report closed');}
    doc.on('update',this.onMutation);
    this.docs.set(name,{doc,release:()=>{doc.off('update',this.onMutation);collabService.disconnect(this.id,name);}});
    return doc;
  }
  async currentHead():Promise<string|null>{try{return (await github(`${this.base}/git/ref/heads/${encodeURIComponent(this.repo.default_branch||'main')}`)).object.sha;}catch(e){if(e instanceof CloudError&&[404,409].includes(e.status))return null;throw e;}}
  async remoteTree(head:string|null):Promise<Tree>{
    if(!head)return {};
    const commit=await github(`${this.base}/git/commits/${head}`);
    this.treeIds.set(head,commit.tree.sha);
    const result=await github(`${this.base}/git/trees/${commit.tree.sha}?recursive=1`);
    if(result.truncated)throw new Error('Repository tree is too large. Use a repository dedicated to this report.');
    if(result.tree.some((e:any)=>e.mode==='120000'||e.type==='commit'))throw new Error('Report repositories cannot contain symlinks or submodules.');
    return Object.fromEntries(result.tree.filter((e:any)=>e.type==='blob').map((e:any)=>[e.path,e.sha]));
  }
  async blob(sha:string):Promise<Uint8Array>{
    const cached=this.blobCache.get(sha);if(cached)return cached.bytes;
    const result=await github(`${this.base}/git/blobs/${sha}`);
    if(result.size>25*1024*1024||result.encoding!=='base64')throw new Error('File exceeds the 25 MiB report limit.');
    const content=from64(result.content);this.blobCache.set(sha,{sha,bytes:content});return content;
  }
  async putBlob(content:Uint8Array):Promise<{sha:string;hash:string}>{
    if(content.length>25*1024*1024)throw new Error('File exceeds the 25 MiB report limit.');
    const hash=await digest(content),known=this.sourceBlobs.get(hash);if(known)return {sha:known,hash};
    const result=await github(`${this.base}/git/blobs`,{content:bytes64(content),encoding:'base64'});
    this.blobCache.set(result.sha,{sha:result.sha,bytes:content});this.sourceBlobs.set(hash,result.sha);return {sha:result.sha,hash};
  }
  async readManifest(tree:Tree):Promise<Manifest|undefined>{
    if(!tree[MANIFEST])return;
    const manifest=JSON.parse(new TextDecoder().decode(await this.blob(tree[MANIFEST]))) as Manifest;
    if(manifest.schema!==2||!Array.isArray(manifest.files)||manifest.files.length>500||!manifest.states||manifest.files.some(f=>!isReportPath(f.path)||!/^([a-f0-9]{40}|[a-f0-9]{64})$/.test(f.sha)))throw new Error('Unsupported or invalid Aztex project manifest.');
    if(Object.keys(manifest.states).some(name=>!/^yjs_(metadata|[0-9a-f-]{36})$/.test(name)))throw new Error('Invalid report recovery document.');
    return manifest;
  }
  async hydrate(manifest:Manifest){
    for(const [name,sha]of Object.entries(manifest.states)){const doc=await this.doc(name);Y.applyUpdate(doc,await this.blob(sha),'github-recovery');}
    // The manifest covers assets and linked documents, including files never opened in this browser.
    for(const entry of manifest.files)this.sourceBlobs.set(entry.sourceHash,entry.sha);
    this.manifest=manifest;
  }
  async initialize(){
    this.progress({stage:'inspect'});
    this.head=await this.currentHead();this.tree=await this.remoteTree(this.head);
    const manifest=await this.readManifest(this.tree);
    await this.doc('yjs_metadata');
    if(manifest){this.progress({stage:'restore'});await this.hydrate(manifest);await this.downloadFiles();this.initialized=true;}
    else{
      this.progress({stage:'lock'});
      // A GitHub compare-and-create lock prevents two browsers seeding different Yjs documents.
      let old:any;try{old=await github(`${this.base}/contents/${LOCK}`);}catch(e){if(!(e instanceof CloudError&&e.status===404))throw e;}
      if(old){const value=JSON.parse(new TextDecoder().decode(from64(old.content)));if(value.expires>Date.now())throw new ReportSetupError('Report setup is reserved by another tab or an interrupted attempt.',this.progressState,value.expires,409);}
      const claim=await github(`${this.base}/contents/${LOCK}`,{message:'Aztex: reserve report initialization',content:bytes64(encode({owner:crypto.randomUUID(),expires:Date.now()+10*60000})),...(old?{sha:old.sha}:{})},'PUT');
      const claimSha=claim.content.sha;
      try{
      this.head=await this.currentHead();this.tree=await this.remoteTree(this.head);
      // Import an existing LaTeX repository; only an empty report uses the sample template.
      const existing=Object.keys(this.tree).filter(isReportPath);
      if(existing.length){
        if(existing.length>500)throw new Error('Report limit: 500 files.');
        let completed=0;for(const path of existing){this.progress({stage:'download',file:path,completed,total:existing.length});const content=await this.blob(this.tree[path]);await this.store(path,content);this.progress({stage:'download',file:path,completed:++completed,total:existing.length});}
      }else await seedReport(`yjs:${this.id}`,this.progress);
      // seedReport writes through another IndexedDB handle; wait for its persisted metadata.
      const persisted=new Y.Doc(),db=new IndexeddbPersistence(`texlyre-project-${this.id}-yjs_metadata`,persisted);
      try{await waitForLocalStorage(db.whenSynced);Y.applyUpdate(this.metadata,Y.encodeStateAsUpdate(persisted));}finally{await db.destroy();persisted.destroy();}
      const main=(await fileStoreService.getAllFiles(false,false,true)).find(f=>f.path==='/main.tex')||(await fileStoreService.getAllFiles(false,false,true)).find(f=>f.path.endsWith('.tex'));
      if(!main)throw new Error('The repository needs a .tex file.');
      this.metadata.getMap('data').set('projectMetadata',{name:reportTitle(this.repo),type:'latex',mainFile:main.path,latexEngine:'busytex-xetex'});
      await this.scanFiles(true);
      await this.link(main.path.replace(/^\//,''));
      // Verify the initializer still owns the claim before its first commit.
      const lock=await github(`${this.base}/contents/${LOCK}`);if(lock.sha!==claimSha)throw new Error('Initialization ownership changed. Reopen the report.');
      this.initialized=true;
      this.progress({stage:'backup'});
      await this.backup(true);
      }catch(error){
        // Release only our own unchanged claim. Never erase another browser's reservation.
        try{const current=await github(`${this.base}/contents/${LOCK}`);if(current.sha===claimSha)await github(`${this.base}/contents/${LOCK}`,{message:'Aztex: release failed report setup',sha:claimSha},'DELETE');}catch{}
        throw error;
      }
    }
    this.provider?.awareness.setLocalStateField('aztexBackup',this.id);
    this.metadata.getMap('cloudCheckpoint').observe(()=>void this.verifyCheckpoint());
    await this.checkRemote();
    await this.refreshPending();
    this.progress({stage:'finish'});this.onProgress=undefined;
  }
  async store(path:string,content:Uint8Array,entry?:Entry){
    if(!isReportPath(path))throw new Error('Invalid report file path');
    const local=await fileStoreService.getFileByPath(`/${path}`,true),parent=path.slice(0,path.lastIndexOf('/'));
    if(path.includes('/'))await fileStoreService.createDirectoryPath(`/${parent}/file`);
    await fileStoreService.storeFile({id:local?.id||crypto.randomUUID(),name:path.split('/').pop()!,path:`/${path}`,type:'file',content:textPath(path)?new TextDecoder().decode(content):Uint8Array.from(content).buffer,isBinary:!textPath(path),documentId:entry?.documentId,lastModified:entry?.lastModified||Date.now(),size:content.length},{showConflictDialog:false});
  }
  async downloadFiles(){
    this.syncing=true;
    try{
      let completed=0;const entries=[...this.files.values()];
      for(const entry of entries){
        if(!this.initialized)this.progress({stage:'download',file:entry.path,completed:++completed,total:entries.length});
        const local=await fileStoreService.getFileByPath(`/${entry.path}`,true);
        if(entry.deleted){if(local&&!local.isDeleted)await fileStoreService.deleteFile(local.id);continue;}
        if(entry.documentId){await this.recoverDocument(entry);if(local?.documentId===entry.documentId&&!local.isDeleted)continue;}
        const content=await this.blob(entry.sha);if(local&&!local.isDeleted&&!entry.documentId&&await digest(bytes(local))===entry.sourceHash)continue;
        await this.store(entry.path,content,entry);
      }
    }finally{this.syncing=false;}
  }
  async scanFiles(showProgress=false){
    if(this.syncing)return;
    if(this.scanTask)return this.scanTask;
    this.scanTask=(async()=>{
      const files=(await fileStoreService.getAllFiles(true,true,true)).filter(f=>f.type==='file'&&isReportPath(f.path.replace(/^\//,'')));
      if(files.length>500||files.reduce((sum,f)=>sum+bytes(f).length,0)>100*1024*1024)throw new Error('Report limit: 500 files and 100 MiB.');
      let completed=0;
      for(const file of files){
        if(showProgress)this.progress({stage:'upload',file:file.path,completed:completed++,total:files.length});
        const path=file.path.replace(/^\//,''),old=this.files.get(path);
        if(file.isDeleted){if(old&&!old.deleted)this.files.set(path,{...old,deleted:true});continue;}
        if(old&&old.documentId===file.documentId&&file.documentId&&!old.deleted){await this.doc(`yjs_${file.documentId}`);continue;}
        const content=bytes(file),hash=await digest(content);
        if(old&&old.sourceHash===hash&&old.documentId===file.documentId&&!old.deleted)continue;
        const {sha}=await this.putBlob(content);
        const recoverySha=file.documentId?(await this.putBlob(Y.encodeStateAsUpdate(await this.doc(`yjs_${file.documentId}`)))).sha:undefined;
        this.files.set(path,{path,sha,sourceHash:hash,size:content.length,documentId:file.documentId,recoverySha,mimeType:file.mimeType,lastModified:file.lastModified});
        if(showProgress)this.progress({stage:'upload',file:file.path,completed,total:files.length});
      }
      if(showProgress)this.progress({stage:'upload',completed:files.length,total:files.length});
    })().finally(()=>{this.scanTask=undefined;});
    return this.scanTask;
  }
  private async recoverDocument(entry:Entry){const doc=await this.doc(`yjs_${entry.documentId}`);if(entry.recoverySha)Y.applyUpdate(doc,await this.blob(entry.recoverySha),'github-seed');return doc;}
  async text(path:string){const entry=this.files.get(path);if(!entry||entry.deleted)return '';if(entry.documentId)return (await this.recoverDocument(entry)).getText('codemirror').toString();return new TextDecoder().decode(await this.blob(entry.sha));}
  async snapshot(upload=false):Promise<Snapshot>{
    const files:Entry[]=[];
    for(const entry of [...this.files.values()].filter(f=>!f.deleted).sort((a,b)=>a.path.localeCompare(b.path))){
      if(entry.documentId){const content=new TextEncoder().encode(await this.text(entry.path)),sourceHash=await digest(content);files.push({...entry,sourceHash,size:content.length,sha:upload?(await this.putBlob(content)).sha:entry.sha});}
      else files.push({...entry});
    }
    const metadata=this.metadata.getMap('data').get('projectMetadata');
    return {files,fingerprint:await digest(encode(stable({files:files.map(({path,sourceHash,documentId})=>({path,sourceHash,documentId})),metadata})))};
  }
  async refreshPending(){this.pending=!this.manifest||(await this.snapshot()).fingerprint!==this.manifest.fingerprint;this.emit();}
  async verifyCheckpoint(){
    const checkpoint=this.metadata.getMap<any>('cloudCheckpoint').get('saved');
    if(!checkpoint?.head||checkpoint.head===this.head)return;
    try{await this.checkRemote();await this.refreshPending();}catch(e){this.fail(e);}
  }
  fail(error:unknown){this.error=(error as Error).message;this.pending=true;this.emit();}
  async checkRemote(){
    if(this.checking)return this.checking;
    this.checking=this.inspectRemote().finally(()=>{this.checking=undefined;});return this.checking;
  }
  private async inspectRemote(){
    const head=await this.currentHead(),tree=await this.remoteTree(head);
    const manifest=await this.readManifest(tree);
    // A newer Aztex checkpoint can be CRDT-merged, preserving this browser's offline edits.
    if(manifest&&(!this.manifest||tree[MANIFEST]!==this.tree[MANIFEST])&&remoteChanges(Object.fromEntries(manifest.files.map(f=>[f.path,f.sha])),tree).length===0){await this.hydrate(manifest);await this.downloadFiles();}
    const base=Object.fromEntries((this.manifest?.files||[]).map(f=>[f.path,f.sha]));
    const changed=this.manifest?remoteChanges(base,tree):[];
    this.head=head;this.tree=tree;
    this.conflict=changed.length?'GitHub has changes to review':null;
    this.emit();return changed;
  }
  async backup(initial=false):Promise<CloudStatus>{
    if(this.backupTask)return this.backupTask;
    this.backupTask=this.performBackup(initial).catch(e=>{this.fail(e);throw e;}).finally(()=>{this.saving=false;this.backupTask=undefined;this.emit();});
    return this.backupTask;
  }
  private async performBackup(initial:boolean){
    this.saving=true;this.emit();await this.scanFiles();
    if(!initial&& (await this.checkRemote()).length)return this.status();
    await this.refreshPending();if(!this.pending&&!initial)return this.status();
    const parent=this.head,source=await this.snapshot(true),states:Record<string,string>={};
    for(const [name,{doc}]of this.docs)states[name]=(await this.putBlob(Y.encodeStateAsUpdate(doc))).sha;
    const manifest:Manifest={schema:2,savedAt:Date.now(),fingerprint:source.fingerprint,files:source.files,states};
    const updates:{path:string;mode:string;type:string;sha:string|null}[]=source.files.map(f=>({path:f.path,mode:'100644',type:'blob',sha:f.sha}));
    const sources=new Set(source.files.map(f=>f.path));
    for(const path of Object.keys(this.tree))if(isReportPath(path)&&!sources.has(path))updates.push({path,mode:'100644',type:'blob',sha:null});
    for(const [name,sha]of Object.entries(states))updates.push({path:`.vocaldive/state/${name}.bin`,mode:'100644',type:'blob',sha});
    updates.push({path:MANIFEST,mode:'100644',type:'blob',sha:(await this.putBlob(encode(manifest))).sha});
    if(this.tree[LOCK])updates.push({path:LOCK,mode:'100644',type:'blob',sha:null});
    const baseTree=parent?(this.treeIds.get(parent)||(await github(`${this.base}/git/commits/${parent}`)).tree.sha):undefined;
    const tree=await github(`${this.base}/git/trees`,{...(baseTree?{base_tree:baseTree}:{}),tree:updates});
    const commit=await github(`${this.base}/git/commits`,{message:'Aztex: automatic report backup',tree:tree.sha,parents:parent?[parent]:[]});
    // A fresh parent check plus force:false rejects races; never rewrite Git history.
    if(await this.currentHead()!==parent)throw new Error('GitHub changed during backup. Check the latest version and retry.');
    await github(`${this.base}/git/refs/heads/${encodeURIComponent(this.repo.default_branch||'main')}`,{sha:commit.sha,force:false},'PATCH');
    this.treeIds.set(commit.sha,tree.sha);this.head=commit.sha;this.manifest=manifest;this.tree={...this.tree,...Object.fromEntries(updates.filter(e=>e.sha).map(e=>[e.path,e.sha!]))};
    for(const e of updates)if(!e.sha)delete this.tree[e.path];
    this.metadata.getMap('cloudCheckpoint').set('saved',{head:this.head,savedAt:manifest.savedAt,fingerprint:manifest.fingerprint});
    this.error=null;this.conflict=null;await this.refreshPending();return this.status();
  }
  async compare(){
    await this.scanFiles();const changed=await this.checkRemote();
    const generation=this.generation,files:ReviewFile[]=[];
    for(const path of changed){const base=this.manifest?.files.find(f=>f.path===path),sha=this.tree[path],binary=!textPath(path);files.push({path,binary,deleted:!sha,base:!binary&&base?new TextDecoder().decode(await this.blob(base.sha)):'',ours:binary?'':await this.text(path),theirs:!binary&&sha?new TextDecoder().decode(await this.blob(sha)):''});}
    // The displayed texts must describe the same generation that the review protects.
    const fingerprint=(await this.snapshot()).fingerprint;
    if(generation!==this.generation)throw new Error('Report changed while comparing. Compare again.');
    this.review={generation:this.generation,remoteHead:this.head!,fingerprint,files,tree:{...this.tree}};return this.review;
  }
  async resolve(body:any){
    const review=this.review;if(!review)throw new Error('Compare the versions first.');
    await this.scanFiles();const fingerprint=(await this.snapshot()).fingerprint,head=await this.currentHead();
    assertReviewFresh(review.fingerprint,fingerprint,review.remoteHead,head||'');
    if(body.generation!==review.generation||body.remoteHead!==head||body.decisions?.length!==review.files.length)throw new Error('Review changed. Compare again.');
    const decisions=new Map<string,any>(body.decisions.map((d:any)=>[d.path,d]));
    if(decisions.size!==review.files.length)throw new Error('Choose one result for every file.');
    const prepared=[];
    for(const file of review.files){const choice=decisions.get(file.path);if(!choice||!['keep','incoming','merge'].includes(choice.action)||file.binary&&choice.action==='merge')throw new Error('Choose a valid result for every file.');const content=choice.action==='incoming'?(review.tree[file.path]?await this.blob(review.tree[file.path]):null):choice.action==='merge'?new TextEncoder().encode(String(choice.content)):undefined;const asset=content&&!this.files.get(file.path)?.documentId?await this.putBlob(content):undefined;prepared.push({file,choice,content,asset});}
    // Re-check after asynchronous blob downloads. Subsequent text edits are synchronous Yjs transactions.
    assertReviewFresh(review.fingerprint,(await this.snapshot()).fingerprint,review.remoteHead,(await this.currentHead())||'');
    if(this.generation!==review.generation)throw new Error('A collaborator edited during review. Compare again.');
    for(const {file,choice,content,asset}of prepared){if(choice.action==='keep')continue;const entry=this.files.get(file.path);if(content===null){if(entry)this.files.set(file.path,{...entry,deleted:true});}else if(content){if(entry?.documentId){const text=this.docs.get(`yjs_${entry.documentId}`)!.doc.getText('codemirror');text.doc!.transact(()=>{text.delete(0,text.length);text.insert(0,new TextDecoder().decode(content));});}else{this.files.set(file.path,{path:file.path,sha:asset!.sha,sourceHash:asset!.hash,size:content.length,lastModified:Date.now()});}}}
    // Review authorizes the remote source tree as the next parent; the next backup still uses CAS.
    this.manifest={...this.manifest!,files:Object.entries(review.tree).filter(([p])=>isReportPath(p)).map(([path,sha])=>({...this.manifest?.files.find(f=>f.path===path),path,sha,sourceHash:'',size:0,lastModified:Date.now()})),fingerprint:''};
    this.review=undefined;this.conflict=null;await this.downloadFiles();return this.backup();
  }
  async patch(edits:{path:string;base:string;content:string}[]){
    if(!edits.length||edits.length>100||new Set(edits.map(e=>e.path)).size!==edits.length)throw new Error('Invalid edit selection.');
    const prepared=[];
    for(const edit of edits){const entry=this.files.get(edit.path);if(!entry||!textPath(edit.path)||entry.deleted||typeof edit.content!=='string')throw new Error('Only existing report text can be edited.');await this.link(edit.path);prepared.push({...edit,entry:this.files.get(edit.path)!});}
    for(const edit of prepared)if(this.docs.get(`yjs_${edit.entry.documentId}`)!.doc.getText('codemirror').toString()!==edit.base)throw new Error('A collaborator changed the file during review. Compare again.');
    for(const edit of prepared){const text=this.docs.get(`yjs_${edit.entry.documentId}`)!.doc.getText('codemirror');text.doc!.transact(()=>{text.delete(0,text.length);text.insert(0,edit.content);},'reviewed-ai');}
    return this.status();
  }
  async link(path:string){
    path=path.replace(/^\//,'');let entry=this.files.get(path);if(!entry||entry.deleted||!textPath(path))throw new Error('Text file not found');
    if(entry.documentId)return entry.documentId;
    // Deterministic document ID per path prevents duplicate links during concurrent opening.
    const hex=await digest(new TextEncoder().encode(`${this.id}/${path}/${entry.sha}`));const id=`${hex.slice(0,8)}-${hex.slice(8,12)}-4${hex.slice(13,16)}-8${hex.slice(17,20)}-${hex.slice(20,32)}`;
    const doc=await this.doc(`yjs_${id}`);
    // All browsers use the same initial Yjs update (stored Git blob), not concurrent text insertion.
    const seed=new Y.Doc();seed.clientID=1;seed.getText('codemirror').insert(0,new TextDecoder().decode(await this.blob(entry.sha)));const update=Y.encodeStateAsUpdate(seed),recoverySha=(await this.putBlob(update)).sha;Y.applyUpdate(doc,update);seed.destroy();
    entry={...entry,documentId:id,recoverySha};this.files.set(path,entry);
    const data=this.metadata.getMap('data'),documents=data.get('documents') as {id:string;name:string}[]||[];
    if(!documents.some(d=>d.id===id))data.set('documents',[...documents,{id,name:`/${path}`,createdAt:Date.now()}]);
    const local=await fileStoreService.getFileByPath(`/${path}`);if(local)await fileStoreService.storeFile({...local,documentId:id},{showConflictDialog:false});
    return id;
  }
  close(){this.closed=true;this.provider?.awareness.setLocalStateField('aztexBackup',null);for(const {release}of this.docs.values())release();this.docs.clear();sessions.delete(this.id);}
}

export function openPeerProject(fullName:string,onProgress?:ReportProgressListener):Promise<CloudStatus>{
  const existing=openingTasks.get(fullName);if(existing)return existing;
  let progress:ReportProgress={stage:'verify'};
  const task=preparePeerProject(fullName,value=>{progress=value;onProgress?.(value);}).catch(error=>{if(error instanceof ReportSetupError)throw error;throw new ReportSetupError((error as Error).message,progress,undefined,error instanceof CloudError?error.status:0);}).finally(()=>openingTasks.delete(fullName));openingTasks.set(fullName,task);return task;
}
async function preparePeerProject(fullName:string,onProgress?:ReportProgressListener):Promise<CloudStatus>{
  if(!/^[\w.-]+\/[\w.-]+$/.test(fullName))throw new Error('Use owner/repository.');
  onProgress?.({stage:'verify'});
  const repo=await github<Repo>(`/repos/${fullName}`);
  if(!repo.private||!repo.permissions?.push)throw new Error('A private repository with write access is required.');
  const id=projectId(repo.id);
  if(sessions.has(id))return peerReport(id).status();
  for(const report of sessions.values())report.close();
  localStorage.setItem(repositoryKey(id),repo.full_name);cloudRuntime.projects.add(id);
  await fileStoreService.initialize(`yjs:${id}`);
  const report=new PeerReport(repo,onProgress);sessions.set(id,report);
  try{await report.initialize();await authService.createProject({name:reportTitle(repo),description:repo.full_name,type:'latex',tags:[],isFavorite:false,docUrl:`yjs:${id}`});return report.status();}catch(e){report.close();cloudRuntime.projects.delete(id);if(e instanceof ReportSetupError)throw e;throw new ReportSetupError((e as Error).message,report.progressState,undefined,e instanceof CloudError?e.status:0);}
}
export function startPeerSession(id:string){
  const report=peerReport(id);let stopped=false,scanning=false,retry=false,timer:ReturnType<typeof setTimeout>|undefined,lastBackup=0;
  const scan=async()=>{if(scanning){retry=true;return;}scanning=true;try{await report.scanFiles();await report.refreshPending();}catch(e){report.fail(e);}finally{scanning=false;if(retry&&!stopped){retry=false;void scan();}}};
  const changed=()=>{clearTimeout(timer);timer=setTimeout(()=>void scan(),500);};
  const unsubscribe=fileStorageEventEmitter.onChange(()=>{if(!report.syncing)changed();});
  const receive=()=>{void report.downloadFiles().then(()=>report.refreshPending()).catch(e=>report.fail(e));};
  report.files.observe(receive);
  const tick=setInterval(()=>{void (async()=>{await scan();if(report.pending&&report.leader&&!report.conflict&&!report.saving&&Date.now()-lastBackup>60000){lastBackup=Date.now();try{await report.backup();}catch{}}})()},5000);
  const unload=(event:BeforeUnloadEvent)=>{if(report.pending||report.saving){event.preventDefault();event.returnValue='';}};
  window.addEventListener('beforeunload',unload);
  void scan();report.emit();
  return ()=>{stopped=true;unsubscribe();report.files.unobserve(receive);clearTimeout(timer);clearInterval(tick);window.removeEventListener('beforeunload',unload);};
}
export async function repositoryTransport(path:string,init:RequestInit):Promise<Response>{
  const body=typeof init.body==='string'?JSON.parse(init.body):{};
  if(path==='/repositories'){
    const repositories:Repo[]=[];
    for(let p=1;p<=10;p++){const result=await github(`/user/repos?per_page=100&page=${p}&sort=pushed&affiliation=owner,collaborator,organization_member`);repositories.push(...result.filter((r:Repo)=>r.private&&r.permissions?.push));if(result.length<100)break;}
    return Response.json({repositories});
  }
  const match=path.match(/^\/projects\/([0-9a-f-]{36})\/(status|backup|review|resolve|patch)$/);if(!match)throw new Error('Unsupported local report operation');
  const report=peerReport(match[1]);let result;
  switch(match[2]){case 'status':result=report.status();break;case 'backup':result=await report.backup();break;case 'review':result=await report.compare();break;case 'resolve':result=await report.resolve(body);break;case 'patch':result=await report.patch(body.edits);break;}
  return Response.json(result);
}
export const enablePeerRepositories=()=>setProjectTransport(repositoryTransport);
export function confirmLeavingReports(){return ![...sessions.values()].some(r=>r.pending||r.saving)||window.confirm('尚有內容未備份至 GitHub。確定要離開嗎？建議先按「立即備份」。');}
