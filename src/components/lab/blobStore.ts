// Git objects never change: one identifier always means the same bytes. Keeping
// them on this device means an unchanged file is fetched from GitHub only once.
import {openDB,type IDBPDatabase} from 'idb';
import type {Tree} from './gitProtocol';
const NAME='aztex-git-objects',LIMIT=250*1048576,TREES=40;
let opened:Promise<IDBPDatabase>|undefined;
const database=()=>opened??=openDB(NAME,1,{
  upgrade(db){db.createObjectStore('blobs');db.createObjectStore('used');db.createObjectStore('trees');},
  terminated(){opened=undefined;},
}).catch(error=>{opened=undefined;throw error;});
// Storage may be full or blocked. The copy on GitHub is always there, so go on without it.
async function quietly<T>(run:(db:IDBPDatabase)=>Promise<T>):Promise<T|undefined>{
  if(typeof indexedDB==='undefined')return undefined;
  try{return await run(await database());}catch{return undefined;}
}
export const readBlob=(sha:string)=>quietly(async db=>{const bytes=await db.get('blobs',sha) as Uint8Array|undefined;if(bytes)await db.put('used',{size:bytes.length,at:Date.now()},sha);return bytes;});
export const keepBlob=(sha:string,bytes:Uint8Array)=>quietly(async db=>{const tx=db.transaction(['blobs','used'],'readwrite');await Promise.all([tx.objectStore('blobs').put(bytes,sha),tx.objectStore('used').put({size:bytes.length,at:Date.now()},sha),tx.done]);});
export interface KeptTree {id:string;tree:Tree;at:number;}
export const readTree=(commit:string)=>quietly(db=>db.get('trees',commit) as Promise<KeptTree|undefined>);
export const keepTree=(commit:string,id:string,tree:Tree)=>quietly(db=>db.put('trees',{id,tree,at:Date.now()},commit));
export const trimBlobs=()=>quietly(async db=>{
  const tx=db.transaction(['blobs','used','trees'],'readwrite');
  const [keys,values,commits,trees]=await Promise.all([tx.objectStore('used').getAllKeys(),tx.objectStore('used').getAll(),tx.objectStore('trees').getAllKeys(),tx.objectStore('trees').getAll()]);
  let total=0;
  for(const {key,value}of keys.map((key,index)=>({key,value:values[index]})).sort((a,b)=>b.value.at-a.value.at)){total+=value.size;if(total>LIMIT){void tx.objectStore('blobs').delete(key);void tx.objectStore('used').delete(key);}}
  for(const {key}of commits.map((key,index)=>({key,at:trees[index].at})).sort((a,b)=>b.at-a.at).slice(TREES))void tx.objectStore('trees').delete(key);
  await tx.done;
});
/** Signing out leaves no copies of private files behind here. */
export const forgetBlobs=()=>quietly(async db=>{const tx=db.transaction(['blobs','used','trees'],'readwrite');await Promise.all([tx.objectStore('blobs').clear(),tx.objectStore('used').clear(),tx.objectStore('trees').clear(),tx.done]);});
