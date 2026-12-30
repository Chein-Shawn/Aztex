import {webcrypto} from 'node:crypto';
import {TextDecoder,TextEncoder} from 'node:util';
Object.assign(globalThis,{TextDecoder,TextEncoder});Object.defineProperty(globalThis,'crypto',{value:webcrypto,configurable:true});
const store=new Map<string,any>(),blobs=new Map<string,string>(),trees=new Map<string,any[]>(),commits=new Map<string,any>(),refs=new Map<string,string>();const calls:string[]=[];
jest.mock('../../src/services/FileStoreService',()=>({fileStoreService:{getFileByPath:async(path:string)=>store.get(path),batchStoreFiles:async(files:any[])=>{for(const file of files)store.set(file.path,file);}}}));
jest.mock('../../src/components/lab/githubClient',()=>({...jest.requireActual('../../src/components/lab/githubClient'),github:async(path:string,body?:any,method=body===undefined?'GET':'POST')=>{
  const {CloudError}=jest.requireActual('../../src/components/lab/cloudRuntime');calls.push(`${method} ${path}`);const id=()=>`id${blobs.size+trees.size+commits.size}`;let m;
  if(path.endsWith('/git/blobs')){const sha=id();blobs.set(sha,body.content);return {sha};}
  if(path.endsWith('/git/trees')){const sha=id();trees.set(sha,body.tree);return {sha};}
  if(path.endsWith('/git/commits')){const sha=id();commits.set(sha,body);return {sha};}
  if(path.endsWith('/git/refs')){refs.set(body.ref,body.sha);return {};}
  if(method==='PATCH'){expect(body.force).toBe(false);expect(commits.get(body.sha).parents).toEqual([refs.get('refs/aztex/preview-v2')]);refs.set(path.replace(/.*\/git\//,''),body.sha);return {};}
  const branch=refs.get('refs/aztex/preview-v2');
  if(path.includes('/git/ref/')&&!branch)throw new CloudError(404,'none');
  if(path.includes('/git/ref/'))return {object:{sha:branch}};
  if(path.includes('/git/trees/')){const commit=path.split('/').pop()!;return {tree:trees.get(commits.get(commit).tree)};}
  if((m=path.match(/blobs\/(\w+)$/)))return {content:blobs.get(m[1])};
  throw new Error(path);}}));
import {restorePreview,savePreview as writePreview} from '../../src/components/lab/previewBackup';
const sourceCommit='a'.repeat(40);
const savePreview=(base:string)=>writePreview(base,sourceCommit,()=>true);
import {readLastPdf,saveLastPdf} from '../../src/services/LastPdfService';
const pdf=(...bytes:number[])=>({status:0,log:'',pdf:new Uint8Array(bytes),artifacts:[{id:'synctex',name:'s',data:new Uint8Array([7])}]});
const ready=jest.fn();document.addEventListener('aztex-last-pdf-ready',ready);
test('the newest PDF is kept on its own branch and shown on another computer',async()=>{
  expect(await savePreview('/repos/a/b')).toBe(false);
  await saveLastPdf('/main.tex','mark',pdf(1,2,3) as any,'busytex-xetex',true);
  expect(await savePreview('/repos/a/b')).toBe(true);expect(await savePreview('/repos/a/b')).toBe(false);
  await saveLastPdf('/main.tex','mark2',pdf(4,5) as any,'busytex-xetex',true);expect(await savePreview('/repos/a/b')).toBe(true);
  const history=[...commits.values()];expect(history[0].parents).toEqual([]);expect(history[1].parents).toHaveLength(1);
  expect([...refs.keys()]).toEqual(['refs/aztex/preview-v2']);
  expect(calls.some(call=>call.includes('heads/aztex-preview'))).toBe(false);
  store.clear();expect(await restorePreview('/repos/a/b',()=>true)).toBe(true);expect(ready).toHaveBeenCalledTimes(1);
  const last=await readLastPdf();expect([...last!.content]).toEqual([4,5]);expect([...last!.positions!]).toEqual([7]);expect(last!.fingerprint).toBe('mark2');
  expect(await savePreview('/repos/a/b')).toBe(false);
});
test('nothing is written into another report opened in the meantime',async()=>{
  store.clear();expect(await restorePreview('/repos/a/b',()=>false)).toBe(false);expect(store.size).toBe(0);
});
test('a local PDF is never replaced',async()=>{
  await saveLastPdf('/main.tex','mine',pdf(9) as any,'busytex-xetex',true);expect(await restorePreview('/repos/a/b',()=>true)).toBe(false);expect([...(await readLastPdf())!.content]).toEqual([9]);
});
test('a PDF is not written after its workspace or source version changed',async()=>{
  const count=commits.size;expect(await writePreview('/repos/a/b',sourceCommit,()=>false)).toBe(false);expect(commits.size).toBe(count);
});
test('a workspace change during upload leaves the existing preview ref unchanged',async()=>{
  const original=refs.get('refs/aztex/preview-v2');let checks=0;
  expect(await writePreview('/repos/a/b','b'.repeat(40),()=>++checks===1)).toBe(false);
  expect(checks).toBe(2);expect(refs.get('refs/aztex/preview-v2')).toBe(original);
});
test('an unrelated existing namespaced ref is preserved',async()=>{
  const original=refs.get('refs/aztex/preview-v2')!;
  commits.set('foreign',{tree:'foreign-tree'});trees.set('foreign-tree',[{path:'notes.txt',sha:'notes'}]);refs.set('refs/aztex/preview-v2','foreign');
  try{await expect(savePreview('/repos/a/b')).rejects.toThrow(/already used/);expect(refs.get('refs/aztex/preview-v2')).toBe('foreign');}
  finally{refs.set('refs/aztex/preview-v2',original);}
});
