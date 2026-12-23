import {cloudJSON,CloudError} from './cloudRuntime';
let access:{token:string;expires:number}|undefined;
let refreshing:Promise<void>|undefined;
async function credentials(){
  if(access&&access.expires>Date.now()+90000)return access.token;
  if(!refreshing)refreshing=(async()=>{
    const update=async()=>{access=await cloudJSON('/auth/token',{});};
    if(navigator.locks)await navigator.locks.request('aztex-github-token',update);else await update();
  })().finally(()=>{refreshing=undefined;});
  await refreshing;return access!.token;
}
export const forgetGithubToken=()=>{access=undefined;};
export interface GithubOptions {signal?:AbortSignal;/** Ask for a file as it is, not wrapped in JSON and a third larger. */raw?:boolean;}
export async function github<T=any>(path:string,body?:unknown,method=body===undefined?'GET':'POST',{signal,raw}:GithubOptions={}):Promise<T>{
  signal?.throwIfAborted();
  if(!path.startsWith('/')||path.startsWith('//'))throw new Error('Invalid GitHub API path');
  const api=import.meta.env?.DEV&&import.meta.env?.VITE_LAB_QA_GITHUB?import.meta.env.VITE_LAB_QA_GITHUB:'https://api.github.com';
  // GitHub refs are cacheable for 60 seconds. A Contents write uses a different
  // URL and does not invalidate that cached ref; every safety check needs live data.
  const response=await fetch(`${api}${path}`,{method,cache:'no-store',signal:signal?('any' in AbortSignal?AbortSignal.any([signal,AbortSignal.timeout(180000)]):signal):AbortSignal.timeout(180000),headers:{Authorization:`Bearer ${await credentials()}`,Accept:raw?'application/vnd.github.raw+json':'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28',...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});
  if(!response.ok){if(response.status===401)access=undefined;let detail='';try{detail=(await response.json()).message||'';}catch{}
    if(response.status===403&&response.headers.get('X-RateLimit-Remaining')==='0')detail=`GitHub API quota exhausted. Retry after ${new Date(Number(response.headers.get('X-RateLimit-Reset'))*1000).toLocaleTimeString()}.`;
    throw new CloudError(response.status,`GitHub (${response.status}): ${detail||'Check repository permission and API quota.'}`);}
  if(raw)return new Uint8Array(await response.arrayBuffer()) as T;
  return (response.status===204?null:await response.json()) as T;
}
export const bytes64=(bytes:Uint8Array)=>{let value='';for(let i=0;i<bytes.length;i+=8192)value+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(value);};
export const from64=(value:string)=>Uint8Array.from(atob(value.replace(/\s/g,'')),c=>c.charCodeAt(0));
export async function digest(bytes:Uint8Array){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',Uint8Array.from(bytes))),b=>b.toString(16).padStart(2,'0')).join('');}
