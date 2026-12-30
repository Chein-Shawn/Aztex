// A share link is made and checked by the collaboration service, but whether it
// still works is recorded only in the owner's repository, as a small Git mark.
import {cloudFetch,cloudJSON} from './cloudRuntime';
import {github} from './githubClient';
export type ShareKind='edit'|'view';
export interface ShareLink {mark:string;kind:ShareKind;expires:number;}
export interface ShareInfo {kind:ShareKind;title:string;inviter:string;expires:number;}
export interface SharedReport {title:string;inviter:string;expires:number;files:{path:string;size:number}[];preview:{path:string;size:number}[];}
const KEY='aztex-share-token';
export const shareAddress=(token:string)=>`${location.origin}${__BASE_PATH__}/#join:${token}`;
export const tokenIn=(hash:string)=>hash.match(/^#join:([\w.-]{20,3000})$/)?.[1];
// Kept only for the trip to GitHub and back.
export const rememberShare=(token:string)=>sessionStorage.setItem(KEY,token);
export const rememberedShare=()=>sessionStorage.getItem(KEY)||undefined;
export const forgetShare=()=>sessionStorage.removeItem(KEY);
export function parseMark(ref:string):ShareLink|undefined{
  const match=ref.match(/^refs\/(aztex\/share\/(edit|view)-(\d{13})-[0-9a-f]{16})$/);
  return match?{mark:match[1],kind:match[2] as ShareKind,expires:Number(match[3])}:undefined;
}
export async function createLink(repo:string,kind:ShareKind,title:string,commit?:string):Promise<ShareLink&{address:string}>{
  const result=await cloudJSON<{token:string;mark:string;expires:number}>('/share',{repo,kind,title,...(commit?{commit}:{})});
  return {kind,mark:result.mark,expires:result.expires,address:shareAddress(result.token)};
}
export const turnOffLink=(repo:string,mark:string)=>github(`/repos/${repo}/git/refs/${mark}`,undefined,'DELETE');
export async function activeLinks(repo:string):Promise<ShareLink[]>{
  const refs=await github<{ref:string}[]>(`/repos/${repo}/git/matching-refs/aztex/share/`),links=refs.map(item=>parseMark(item.ref)).filter(link=>link!==undefined);
  // Marks of links that ran out are of no use to anyone.
  for(const link of links)if(link.expires<Date.now())void turnOffLink(repo,link.mark).catch(()=>{});
  return links.filter(link=>link.expires>Date.now()).sort((a,b)=>b.expires-a.expires);
}
export const shareInfo=(token:string)=>cloudJSON<ShareInfo>('/shared',{token});
export const joinShare=(token:string)=>cloudJSON<{repo:string;accept?:string}>('/shared/join',{token});
export const sharedReport=(token:string)=>cloudJSON<SharedReport>('/shared/files',{token});
export const sharedBytes=async(token:string,path:string,preview=false)=>new Uint8Array(await (await cloudFetch('/shared/file',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token,path,preview})})).arrayBuffer());
