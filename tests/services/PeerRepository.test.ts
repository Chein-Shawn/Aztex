import * as Y from 'yjs';
import {createHash,webcrypto} from 'node:crypto';
import {openPeerProject,peerReport} from '../../src/components/lab/peerRepository';
import {github,digest} from '../../src/components/lab/githubClient';
import {cloudRuntime,CloudError} from '../../src/components/lab/cloudRuntime';
import * as runtimeModule from '../../src/components/lab/cloudRuntime';
import type {FileNode} from '../../src/types/files';
import {OpeningCancelled} from '../../src/components/lab/reportProgress';
import {readLastPdf,sourceFingerprint} from '../../src/services/LastPdfService';
import {savePreview} from '../../src/components/lab/previewBackup';

jest.mock('../../src/services/LastPdfService',()=>({...jest.requireActual('../../src/services/LastPdfService'),readLastPdf:jest.fn()}));
jest.mock('../../src/components/lab/previewBackup',()=>({...jest.requireActual('../../src/components/lab/previewBackup'),savePreview:jest.fn()}));

const mockFiles=new Map<string,FileNode>();
const mockDocs=new Map<string,Y.Doc>();
jest.mock('../../src/services/FileStoreService',()=>({fileStoreService:{getCurrentProjectId:()=>id,initialize:jest.fn(),getAllFiles:async()=>[...mockFiles.values()],replaceUnlinkedTexts:async(_id:string,edits:any[])=>{for(const e of edits){const file=mockFiles.get(e.path);if(!file||file.content!==e.base)throw new Error("changed");}for(const e of edits)mockFiles.set(e.path,{...mockFiles.get(e.path)!,content:e.content});},getFileByPath:async(p:string)=>mockFiles.get(p),createDirectoryPath:jest.fn(),storeFile:async(f:FileNode)=>{mockFiles.set(f.path,f);},deleteFile:async(id:string)=>{for(const f of mockFiles.values())if(f.id===id)f.isDeleted=true;}},fileStorageEventEmitter:{onChange:()=>()=>{}}}));
// The device's own copies of Git objects, kept in memory so each test starts empty.
const mockKept={blobs:new Map<string,Uint8Array>(),trees:new Map<string,any>()};
jest.mock('../../src/components/lab/blobStore',()=>({readBlob:async(sha:string)=>mockKept.blobs.get(sha),keepBlob:async(sha:string,bytes:Uint8Array)=>{mockKept.blobs.set(sha,bytes);},readTree:async(sha:string)=>mockKept.trees.get(sha),keepTree:async(sha:string,id:string,tree:any)=>{mockKept.trees.set(sha,{id,tree:{...tree}});},trimBlobs:async()=>{}}));
jest.mock('../../src/services/AuthService',()=>({authService:{createProject:jest.fn()}}));
jest.mock('../../src/services/CollabService',()=>({collabService:{connect:(_id:string,name:string)=>{if(!mockDocs.has(name))mockDocs.set(name,new (require('yjs').Doc)());return {doc:mockDocs.get(name)};},getDocContainer:()=>({provider:{awareness:{clientID:9,getStates:()=>new Map([[9,{aztexBackup:'00000000-0000-4000-8000-00000000002a'}]]),setLocalStateField:jest.fn()}}}),disconnect:jest.fn()}}));
jest.mock('../../src/components/lab/githubClient',()=>({...jest.requireActual('../../src/components/lab/githubClient'),github:jest.fn()}));

const id='00000000-0000-4000-8000-00000000002a',docId='11111111-1111-4111-8111-111111111111';
const repo={id:42,full_name:'student/report',private:true,default_branch:'main',permissions:{push:true}};
let branch:string,counter:number,blobs:Map<string,Uint8Array>,trees:Map<string,Record<string,string>>,commits:Map<string,{tree:string;parent:string}>,raceOnCommit=false,racePath='other.tex';
const next=()=> (++counter).toString(16).padStart(40,'0');
function blob(content:Uint8Array){const sha=createHash('sha1').update(content).digest('hex');blobs.set(sha,content);return sha;}
function commit(tree:Record<string,string>,parent=branch){const treeId=next();trees.set(treeId,tree);const sha=next();commits.set(sha,{tree:treeId,parent});return sha;}
const encode=(s:string)=>new TextEncoder().encode(s);
async function fakeGithub(path:string,body?:any,method=body===undefined?'GET':'POST'):Promise<any>{
  const suffix=path.replace('/repos/student/report','');
  if(path==='/repos/student/report')return repo;
  if(suffix.startsWith('/contents/')){
    const path=suffix.slice('/contents/'.length),tree={...trees.get(commits.get(branch)!.tree)!},old=tree[path];
    if(method==='GET'){if(!old)throw new CloudError(404,'Not found');return {sha:old,content:Buffer.from(blobs.get(old)!).toString('base64')};}
    if(body.sha&&body.sha!==old)throw new CloudError(409,'Contents changed');
    if(method==='DELETE'){delete tree[path];branch=commit(tree);return {};}
    const sha=blob(new Uint8Array(Buffer.from(body.content,'base64')));tree[path]=sha;branch=commit(tree);return {content:{sha}};
  }
  if(suffix==='/git/ref/heads/main')return {object:{sha:branch}};
  if(suffix.startsWith('/git/commits/')&&method==='GET'){const c=commits.get(suffix.split('/')[3])!;return {tree:{sha:c.tree},parents:[c.parent]};}
  if(suffix.startsWith('/git/trees/')&&method==='GET'){const sha=suffix.split('/')[3].split('?')[0],tree=trees.get(commits.get(sha)?.tree||sha)!;return {tree:Object.entries(tree).map(([path,sha])=>({path,sha,type:'blob',mode:'100644'})),truncated:false};}
  if(suffix.startsWith('/git/blobs/')&&method==='GET'){const value=blobs.get(suffix.split('/')[3])!;return {content:Buffer.from(value).toString('base64'),size:value.length,encoding:'base64'};}
  if(suffix==='/git/blobs')return {sha:blob(new Uint8Array(Buffer.from(body.content,'base64')))};
  if(suffix==='/git/trees') {if(body.base_tree&&!trees.has(body.base_tree))throw new Error('base_tree must reference a tree object');const tree={...trees.get(body.base_tree)};for(const e of body.tree){if(e.sha===null)delete tree[e.path];else tree[e.path]=e.sha;}const sha=next();trees.set(sha,tree);return {sha};}
  if(suffix==='/git/commits'){const sha=next();commits.set(sha,{tree:body.tree,parent:body.parents[0]});if(raceOnCommit){raceOnCommit=false;branch=commit({...trees.get(commits.get(branch)!.tree)!,[racePath]:blob(encode('remote race'))});}return {sha};}
  if(suffix==='/git/refs/heads/main'&&method==='PATCH'){if(body.force||commits.get(body.sha)?.parent!==branch)throw new CloudError(422,'Non-fast-forward');branch=body.sha;return {object:{sha:branch}};}
  throw new Error(`Unexpected GitHub request ${method} ${suffix}`);
}
beforeEach(async()=>{
  jest.clearAllMocks();
  (readLastPdf as jest.Mock).mockResolvedValue(null);
  (savePreview as jest.Mock).mockResolvedValue(true);
  Object.defineProperty(globalThis,'crypto',{value:webcrypto,configurable:true});
  counter=0;blobs=new Map();trees=new Map();commits=new Map();mockFiles.clear();mockDocs.clear();mockKept.blobs.clear();mockKept.trees.clear();localStorage.clear();
  // This environment cannot read back the binary updates of an earlier test.
  globalThis.indexedDB=new (require('fake-indexeddb/lib/FDBFactory').default||require('fake-indexeddb/lib/FDBFactory'))();raceOnCommit=false;racePath='other.tex';
  cloudRuntime.user={id:'7',login:'student',appSlug:'test'};
  const source=encode('first version'),sha=blob(source),sourceHash=await digest(source);
  const metadata=new Y.Doc(),text=new Y.Doc();text.getText('codemirror').insert(0,'first version');
  metadata.getMap('data').set('projectMetadata',{name:'report',mainFile:'/main.tex',latexEngine:'busytex-xetex'});
  metadata.getMap('data').set('documents',[{id:docId,name:'/main.tex'}]);
  const entry={path:'main.tex',sha,sourceHash,documentId:docId,size:source.length,lastModified:1};metadata.getMap('cloudFiles').set('main.tex',entry);
  const states={yjs_metadata:blob(Y.encodeStateAsUpdate(metadata)),[`yjs_${docId}`]:blob(Y.encodeStateAsUpdate(text))};metadata.destroy();text.destroy();
  const manifest={schema:2,savedAt:1,fingerprint:'initial',files:[entry],states};
  branch=commit({'main.tex':sha,'.vocaldive/project.json':blob(encode(JSON.stringify(manifest)))});
  (github as jest.Mock).mockImplementation(fakeGithub);
});
afterEach(()=>{try{peerReport(id).close();}catch{}for(const d of mockDocs.values())d.destroy();});

test('browser restores linked text and writes source plus Yjs recovery in one non-forced commit',async()=>{
  await openPeerProject(repo.full_name);const report=peerReport(id);
  expect(await report.text('main.tex')).toBe('first version');
  const doc=mockDocs.get(`yjs_${docId}`)!,text=doc.getText('codemirror');text.insert(text.length,' + live edit');
  const status=await report.backup();expect(status.pending).toBe(false);expect(status.saving).toBe(false);expect(status.head).toBe(branch);
  const tree=trees.get(commits.get(branch)!.tree)!;expect(new TextDecoder().decode(blobs.get(tree['main.tex']))).toBe('first version + live edit');
  const manifest=JSON.parse(new TextDecoder().decode(blobs.get(tree['.vocaldive/project.json'])));expect(manifest.states[`yjs_${docId}`]).toBeTruthy();
  expect((github as jest.Mock).mock.calls.find(c=>c[2]==='PATCH')?.[1].force).toBe(false);
});
test('a report with a file made in the editor under a short id opens again',async()=>{
  const shortId='g0ltwugkfwu',tree=trees.get(commits.get(branch)!.tree)!,manifest=JSON.parse(new TextDecoder().decode(blobs.get(tree['.vocaldive/project.json'])));
  const added=new Y.Doc();added.getText('codemirror').insert(0,'@article{new}');const source=encode('@article{new}'),sha=blob(source);
  manifest.states[`yjs_${shortId}`]=blob(Y.encodeStateAsUpdate(added));added.destroy();
  const entry={path:'new.bib',sha,sourceHash:await digest(source),documentId:shortId,size:source.length,lastModified:1};manifest.files.push(entry);
  const metadata=new Y.Doc();Y.applyUpdate(metadata,blobs.get(manifest.states.yjs_metadata)!);metadata.getMap('cloudFiles').set('new.bib',entry);
  manifest.states.yjs_metadata=blob(Y.encodeStateAsUpdate(metadata));metadata.destroy();
  branch=commit({...tree,'new.bib':sha,'.vocaldive/project.json':blob(encode(JSON.stringify(manifest)))});
  await openPeerProject(repo.full_name);expect(await peerReport(id).text('new.bib')).toBe('@article{new}');
});
test('recovery names that could leave the state folder are still refused',async()=>{
  const tree=trees.get(commits.get(branch)!.tree)!,manifest=JSON.parse(new TextDecoder().decode(blobs.get(tree['.vocaldive/project.json'])));
  manifest.states['yjs_../../main']=manifest.states.yjs_metadata;branch=commit({...tree,'.vocaldive/project.json':blob(encode(JSON.stringify(manifest)))});
  await expect(openPeerProject(repo.full_name)).rejects.toThrow('Invalid report recovery document.');
});
test('external Git changes pause backup and review protects concurrent shared edits',async()=>{
  await openPeerProject(repo.full_name);const report=peerReport(id);await report.backup();
  mockDocs.get(`yjs_${docId}`)!.getText('codemirror').insert(0,'local ');
  const old=branch,tree={...trees.get(commits.get(branch)!.tree)!,'main.tex':blob(encode('external Git edit'))};branch=commit(tree);
  const status=await report.backup();expect(status.conflict).toBeTruthy();expect(branch).not.toBe(old);
  const comparison=await report.compare();expect(comparison.files[0]).toMatchObject({path:'main.tex',ours:'local first version',theirs:'external Git edit'});
  mockDocs.get(`yjs_${docId}`)!.getText('codemirror').insert(0,'concurrent ');
  await expect(report.resolve({...comparison,decisions:[{path:'main.tex',action:'incoming'}]})).rejects.toThrow(/changed/i);
  expect(await report.text('main.tex')).toBe('concurrent local first version');
});
test('reviewed combination preserves the external commit as parent',async()=>{
  await openPeerProject(repo.full_name);const report=peerReport(id);await report.backup();mockDocs.get(`yjs_${docId}`)!.getText('codemirror').insert(0,'local ');branch=commit({...trees.get(commits.get(branch)!.tree)!,'main.tex':blob(encode('incoming'))});const external=branch;
  const comparison=await report.compare();await report.resolve({...comparison,decisions:[{path:'main.tex',action:'merge',content:'combined'}]});
  expect(commits.get(branch)!.parent).toBe(external);expect(await report.text('main.tex')).toBe('combined');
});
test('a new remote commit during upload is never overwritten',async()=>{
  await openPeerProject(repo.full_name);const report=peerReport(id);raceOnCommit=true;
  expect((await report.backup()).conflict).toBeTruthy();
  expect(trees.get(commits.get(branch)!.tree)!['other.tex']).toBeTruthy();expect(report.status().pending).toBe(true);
});
test('delete-only Yjs edits mark Git backup pending and stale AI proposals do not apply',async()=>{
  await openPeerProject(repo.full_name);const report=peerReport(id);await report.backup();
  const text=mockDocs.get(`yjs_${docId}`)!.getText('codemirror');text.delete(0,1);await report.refreshPending();expect(report.status().pending).toBe(true);
  await expect(report.patch([{path:'main.tex',base:'first version',content:'AI replacement'}])).rejects.toThrow(/changed/);expect(text.toString()).toBe('irst version');
});
const LOCKFILE='.vocaldive/initializing.json',locked=()=>trees.get(commits.get(branch)!.tree)![LOCKFILE];
const own=async(content='\\documentclass{article}\\begin{document}My own report\\end{document}')=>{mockFiles.set('/main.tex',{id:'main',path:'/main.tex',name:'main.tex',type:'file',content,lastModified:1});};
const reserve=(owner:string,expires=Date.now()+60000)=>{branch=commit({[LOCKFILE]:blob(encode(JSON.stringify({owner,expires})))});return expires;};
test('failed initialization releases its own claim, and the retry writes the same upload',async()=>{
  branch=commit({});const upload=jest.fn().mockRejectedValueOnce(new Error('Template download interrupted')).mockImplementation(()=>own());
  await expect(openPeerProject(repo.full_name,undefined,upload,'draft')).rejects.toThrow('Template download interrupted');expect(locked()).toBeUndefined();
  expect((await openPeerProject(repo.full_name,undefined,upload,'draft')).pending).toBe(false);
  expect(new TextDecoder().decode(blobs.get(trees.get(commits.get(branch)!.tree)!['main.tex']))).toContain('My own report');
});
test('an empty repository never receives a sample: the reader is asked, and nothing is written',async()=>{
  branch=commit({'README.md':blob(encode('hello'))});const before=branch;
  await expect(openPeerProject(repo.full_name)).rejects.toMatchObject({reason:'empty'});expect(branch).toBe(before);
});
test('an active claim from another device is preserved, exposes its time, and can be continued here',async()=>{
  const expires=reserve('other-browser');
  await expect(openPeerProject(repo.full_name,undefined,own as any,'draft')).rejects.toMatchObject({status:409,retryAt:expires,reason:'reserved',progress:{stage:'lock'}});
  expect((github as jest.Mock).mock.calls.filter(c=>c[2]==='DELETE')).toHaveLength(0);
  expect((await openPeerProject(repo.full_name,undefined,()=>own(),'draft',{takeover:true})).initialized).toBe(true);expect(locked()).toBeUndefined();
});
test('a claim this browser left behind by a reload is taken over without waiting',async()=>{
  localStorage.setItem('aztex-setup-owner','this-browser');reserve('this-browser');
  expect((await openPeerProject(repo.full_name,undefined,()=>own(),'draft')).initialized).toBe(true);
});
test('cancelling during setup removes the claim, frees the next opening, and commits no report',async()=>{
  branch=commit({});const controller=new AbortController();
  const task=openPeerProject(repo.full_name,undefined,async(_id,progress)=>{progress({stage:'local'});controller.abort(new OpeningCancelled());progress({stage:'local'});},'draft',{signal:controller.signal});
  await expect(task).rejects.toBeInstanceOf(OpeningCancelled);expect(locked()).toBeUndefined();
  expect(Object.keys(trees.get(commits.get(branch)!.tree)!)).toEqual([]);expect(()=>peerReport(id)).toThrow();
  expect((await openPeerProject(repo.full_name,undefined,()=>own(),'draft')).initialized).toBe(true);
});
test('a cancel after the report was written to GitHub no longer leaves it half done',async()=>{
  branch=commit({});const controller=new AbortController();let final=false;
  const status=await openPeerProject(repo.full_name,value=>{if(value.final){final=true;controller.abort(new OpeningCancelled());}},()=>own(),'draft',{signal:controller.signal});
  expect(final).toBe(true);expect(status.initialized).toBe(true);expect(status.pending).toBe(false);
});
test('opening again fetches only what changed',async()=>{
  const image=new Uint8Array([137,80,78,71,0,1]),sha=blob(image);await openPeerProject(repo.full_name);
  mockFiles.set('/plot.png',{id:'plot',name:'plot.png',path:'/plot.png',type:'file',content:image.buffer,isBinary:true,lastModified:2});
  await peerReport(id).backup();peerReport(id).close();(github as jest.Mock).mockClear();
  await openPeerProject(repo.full_name);const asked=(github as jest.Mock).mock.calls.map(c=>c[0] as string);
  expect(asked.filter(path=>path.includes('/git/blobs/'))).toEqual([]);expect(asked).not.toContain(`${'/repos/student/report'}/git/blobs/${sha}`);
  expect(asked.filter(path=>!path.includes('preview')&&!path.includes('/git/ref/')&&path!=='/repos/student/report')).toEqual([]);
});
test('simultaneous open requests await one initialization, not a half-ready session',async()=>{
  let release!:(repo:unknown)=>void;(github as jest.Mock).mockImplementationOnce(()=>new Promise(resolve=>{release=resolve;}));
  const a=openPeerProject(repo.full_name),b=openPeerProject(repo.full_name);expect(a).toBe(b);release(repo);
  const [first,second]=await Promise.all([a,b]);expect(first.initialized).toBe(true);expect(second.initialized).toBe(true);
});
test('binary uploads are backed up, and restoring a version appends history and restores source',async()=>{
  await openPeerProject(repo.full_name);const report=peerReport(id);await report.backup();const original=branch;
  const text=mockDocs.get(`yjs_${docId}`)!.getText('codemirror');text.insert(text.length,' newer');
  mockFiles.set('/plot.png',{id:'plot',name:'plot.png',path:'/plot.png',type:'file',content:new Uint8Array([137,80,78,71,0,255]).buffer,isBinary:true,lastModified:2});
  await report.backup();const newer=branch;expect(trees.get(commits.get(newer)!.tree)!['plot.png']).toBeTruthy();
  await report.restoreVersion(original);expect(await report.text('main.tex')).toBe('first version');expect(commits.get(branch)!.parent).toBe(newer);
  expect(trees.get(commits.get(branch)!.tree)!['plot.png']).toBeUndefined();
});
test('restoration protects unbacked edits and new uploads cannot silently replace an existing report',async()=>{
  await openPeerProject(repo.full_name);const report=peerReport(id);await report.backup();const original=branch;
  mockDocs.get(`yjs_${docId}`)!.getText('codemirror').insert(0,'unsaved ');await expect(report.restoreVersion(original)).rejects.toThrow(/Back up current/);
  await expect(openPeerProject(repo.full_name,undefined,async()=>{},'different-upload')).rejects.toThrow(/empty private repository/);
  expect(await report.text('main.tex')).toBe('unsaved first version');
});
test('a failed incoming asset download cannot overwrite it with a stale local copy',async()=>{
  await openPeerProject(repo.full_name);const report=peerReport(id);await report.backup();
  const content=new Uint8Array([4,5,6]),sha=blob(content),sourceHash=await digest(content);
  mockFiles.set('/plot.png',{id:'plot',name:'plot.png',path:'/plot.png',type:'file',content:new Uint8Array([1,2,3]).buffer,lastModified:1});
  report.files.set('plot.png',{path:'plot.png',sha,sourceHash,size:3,lastModified:2});
  (github as jest.Mock).mockImplementation(async(path:string,...args:any[])=>{if(path.endsWith(`/git/blobs/${sha}`))throw new CloudError(503,'Offline');return fakeGithub(path,args[0],args[1]);});
  await expect(report.downloadFiles()).rejects.toThrow('Offline');await expect(report.scanFiles()).rejects.toThrow(/Incoming files/);expect(report.files.get('plot.png')!.sha).toBe(sha);
  (github as jest.Mock).mockImplementation(fakeGithub);await report.backup();expect([...new Uint8Array(mockFiles.get('/plot.png')!.content as ArrayBuffer)]).toEqual([4,5,6]);
});
test('a concurrent internal-only Git update is safely retried, including the first-backup path',async()=>{
  await openPeerProject(repo.full_name);const report=peerReport(id);
  racePath='.vocaldive/peer-note.txt';raceOnCommit=true;
  const status=await report.backup(true);expect(status.pending).toBe(false);expect(status.conflict).toBeNull();
  const tree=trees.get(commits.get(branch)!.tree)!;expect(tree['.vocaldive/peer-note.txt']).toBeTruthy();expect(tree['main.tex']).toBeTruthy();
});
test('restoring refuses edits that arrive while historical files are loading',async()=>{
  await openPeerProject(repo.full_name);const report=peerReport(id);await report.backup();const original=branch;
  const load=report.versionFiles.bind(report);jest.spyOn(report,'versionFiles').mockImplementation(async sha=>{const version=await load(sha);mockDocs.get(`yjs_${docId}`)!.getText('codemirror').insert(0,'collaborator ');return version;});
  await expect(report.restoreVersion(original)).rejects.toThrow(/changed/i);
  expect(await report.text('main.tex')).toBe('collaborator first version');expect(branch).toBe(original);
});
test('a closed report cannot start a backup against another active local store',async()=>{
  await openPeerProject(repo.full_name);const report=peerReport(id);report.close();
  (github as jest.Mock).mockClear();await expect(report.backup()).rejects.toThrow(/closed/i);expect(github).not.toHaveBeenCalled();
});
test('first initialization reads the post-reservation head through the real HTTP client despite browser caching',async()=>{
  const direct=jest.requireActual('../../src/components/lab/githubClient');direct.forgetGithubToken();
  const credentials=jest.spyOn(runtimeModule,'cloudJSON').mockResolvedValue({token:'synthetic-token',expires:Date.now()+3600000});
  const oldFetch=global.fetch,cache=new Map<string,unknown>();
  const requests:RequestInit[]=[];
  global.fetch=jest.fn(async(url:RequestInfo|URL,init:RequestInit={})=>{
    const path=String(url).replace('https://api.github.com',''),method=init.method||'GET';requests.push(init);
    try{
      let data;if(method==='GET'&&init.cache!=='no-store'&&cache.has(path))data=cache.get(path);
      else {data=await fakeGithub(path,init.body?JSON.parse(String(init.body)):undefined,method);if(method==='GET')cache.set(path,data);}
      return {ok:true,status:200,headers:{get:()=>null},json:async()=>data} as unknown as Response;
    }catch(error){return {ok:false,status:(error as CloudError).status||500,headers:{get:()=>null},json:async()=>({message:(error as Error).message})} as unknown as Response;}
  }) as typeof fetch;
  (github as jest.Mock).mockImplementation(direct.github);
  branch=commit({'.vocaldive/README.md':blob(encode('Private report'))});
  try{
    const status=await openPeerProject(repo.full_name,undefined,async()=>{mockFiles.set('/main.tex',{id:'main',path:'/main.tex',name:'main.tex',type:'file',content:'\\documentclass{article}\\begin{document}Test\\end{document}',lastModified:1});},'synthetic-draft');
    expect(status.initialized).toBe(true);expect(status.pending).toBe(false);
    const saved=trees.get(commits.get(branch)!.tree)!;expect(saved['.vocaldive/project.json']).toBeTruthy();expect(saved['.vocaldive/initializing.json']).toBeUndefined();
    expect(requests.filter(r=>r.method==='GET').every(r=>r.cache==='no-store')).toBe(true);
  }finally{global.fetch=oldFetch;credentials.mockRestore();direct.forgetGithubToken();}
});
test('an explicit non-fast-forward rejection retries safely even if the next ref read is temporarily stale',async()=>{
  await openPeerProject(repo.full_name);const report=peerReport(id),old=branch;let rejected=false,staleReads=0;
  (github as jest.Mock).mockImplementation(async(path:string,body?:any,method?:string)=>{
    if(path.endsWith('/git/refs/heads/main')&&method==='PATCH'&&!rejected){rejected=true;branch=commit({...trees.get(commits.get(branch)!.tree)!,'.vocaldive/note.txt':blob(encode('Concurrent internal update'))});staleReads=1;throw new CloudError(422,'GitHub (422): Update is not a fast forward');}
    if(path.endsWith('/git/ref/heads/main')&&staleReads-- >0)return {object:{sha:old}};
    return fakeGithub(path,body,method);
  });
  const status=await report.backup(true);expect(status.pending).toBe(false);expect(status.saving).toBe(false);
  expect(trees.get(commits.get(branch)!.tree)!['.vocaldive/note.txt']).toBeTruthy();
  expect((github as jest.Mock).mock.calls.filter(c=>c[2]==='PATCH')).toHaveLength(2);
});
test('an unrelated GitHub validation rejection is not hidden by race retries',async()=>{
  await openPeerProject(repo.full_name);const report=peerReport(id);
  (github as jest.Mock).mockImplementation(async(path:string,body?:any,method?:string)=>{if(method==='PATCH')throw new CloudError(422,'GitHub (422): Protected branch rule rejected this commit');return fakeGithub(path,body,method);});
  await expect(report.backup()).rejects.toThrow(/Protected branch/);
  expect((github as jest.Mock).mock.calls.filter(c=>c[2]==='PATCH')).toHaveLength(1);
});

test('non-overlapping local and Git edits merge automatically and preserve both versions',async()=>{
  await openPeerProject(repo.full_name);const report=peerReport(id),text=mockDocs.get(`yjs_${docId}`)!.getText('codemirror');
  text.delete(0,text.length);text.insert(0,'first\nmiddle\nlast');await report.backup();
  text.delete(0,5);text.insert(0,'local first');
  branch=commit({...trees.get(commits.get(branch)!.tree)!,'main.tex':blob(encode('first\nmiddle\nremote last'))});const external=branch;
  const status=await report.backup();expect(status.conflict).toBeNull();expect(await report.text('main.tex')).toBe('local first\nmiddle\nremote last');expect(commits.get(branch)!.parent).toBe(external);
});

test('unopened plain text merges disjoint local and GitHub changes without linking a Yjs document',async()=>{
  await openPeerProject(repo.full_name);const report=peerReport(id);
  mockFiles.set('/notes.tex',{id:'notes',name:'notes.tex',path:'/notes.tex',type:'file',content:'first\nmiddle\nlast'});await report.backup();
  mockFiles.get('/notes.tex')!.content='local first\nmiddle\nlast';
  branch=commit({...trees.get(commits.get(branch)!.tree)!,['notes.tex']:blob(encode('first\nmiddle\nremote last'))});
  const status=await report.backup();expect(status.conflict).toBeNull();expect(mockFiles.get('/notes.tex')!.content).toBe('local first\nmiddle\nremote last');expect(await report.text('notes.tex')).toBe('local first\nmiddle\nremote last');expect(mockFiles.get('/notes.tex')!.documentId).toBeUndefined();
});

async function matchingPdf(){
  const nodes=await Promise.all([...mockFiles.values()].filter(file=>!file.isDeleted).map(async file=>({...file,content:file.documentId?await peerReport(id).text(file.path.replace(/^\//,'')):file.content})));
  return {main:'/main.tex',pdf:'/main.pdf',bytes:3,fingerprint:await sourceFingerprint('/main.tex',nodes),engine:'busytex-xetex',automatic:true,day:new Date().toDateString(),content:new Uint8Array([1,2,3])};
}
test('share preparation binds the checked PDF to the backed-up source commit',async()=>{
  await openPeerProject(repo.full_name);const report=peerReport(id);await report.backup();
  const pdf=await matchingPdf();(readLastPdf as jest.Mock).mockResolvedValue(pdf);
  expect(await report.prepareShare()).toBe(branch);
  expect(savePreview).toHaveBeenCalledWith('/repos/student/report',branch,expect.any(Function),pdf);
});
test('share preparation rejects a PDF containing a deleted passage',async()=>{
  await openPeerProject(repo.full_name);const report=peerReport(id);await report.backup();
  const pdf=await matchingPdf();(readLastPdf as jest.Mock).mockResolvedValue(pdf);
  mockDocs.get(`yjs_${docId}`)!.getText('codemirror').delete(0,5);
  await expect(report.prepareShare()).rejects.toThrow('Compile the latest version');
  expect(savePreview).not.toHaveBeenCalled();
});
test('an edit during PDF upload prevents sharing an unchecked report version',async()=>{
  await openPeerProject(repo.full_name);const report=peerReport(id);await report.backup();
  (readLastPdf as jest.Mock).mockResolvedValue(await matchingPdf());
  (savePreview as jest.Mock).mockImplementationOnce(async()=>{mockDocs.get(`yjs_${docId}`)!.getText('codemirror').insert(0,'changed ');return false;});
  await expect(report.prepareShare()).rejects.toThrow('changed while preparing');
});
