// Share links. Nothing is stored here: a link is an encrypted note, and it works
// only while its mark (a Git ref) still exists in the owner's own repository.
import {EncryptJWT,jwtDecrypt} from 'jose';
import {checkRepo,gh,installationFor,installationToken} from '../github';
import {HttpError,json,safePath,unbase64,type Login} from '../model';
import type {PeerEnv} from './index';
export const LINK_LIFETIME=86400000,MARK='aztex/share/',PREVIEW='aztex-preview';
const PREVIEW_FILES=new Set(['preview.json','preview.pdf','preview.synctex.gz']);
export interface Share {kind:'edit'|'view';repo:string;repoId:number;branch:string;installation:number;mark:string;inviter:string;title:string;expires:number;}
// A different key than the sign-in cookie, so neither can stand in for the other.
const shareKey=async(env:PeerEnv)=>{const secret=unbase64(env.SESSION_KEY),label=new TextEncoder().encode('aztex-share-v1:'),bytes=new Uint8Array(label.length+secret.length);bytes.set(label);bytes.set(secret,label.length);return new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));};
const gone=()=>new HttpError(410,'This link has expired or was turned off. Ask for a new one.');
const tokens=new Map<string,{value:string;expires:number}>();
async function appToken(env:PeerEnv,share:Pick<Share,'installation'|'repoId'>,permissions:Record<string,string>){
  const name=JSON.stringify([share.installation,share.repoId,permissions]),known=tokens.get(name);
  if(known&&known.expires>Date.now())return known.value;
  const value=await installationToken(env,share.installation,share.repoId,permissions);
  if(tokens.size>200)tokens.clear();
  tokens.set(name,{value,expires:Date.now()+45*60000});return value;
}
async function open(env:PeerEnv,body:{token?:unknown}):Promise<{share:Share;reader:string}> {
  if(typeof body.token!=='string'||body.token.length>3000)throw new HttpError(400,'This link is incomplete. Copy it again.');
  let share:Share;
  try{share=(await jwtDecrypt(body.token,await shareKey(env))).payload as unknown as Share;}catch{throw gone();}
  if(share.expires<Date.now())throw gone();
  const reader=await appToken(env,share,{contents:'read'});
  try{
    // GitHub answers a missing ref with its near matches, so compare the name.
    const ref=await gh<any>(reader,`/repos/${share.repo}/git/ref/${share.mark}`);if(ref?.ref!==`refs/${share.mark}`)throw gone();
  }catch(error){if(error instanceof HttpError&&error.status===404)throw gone();throw error;}
  return {share,reader};
}
export async function createShare(env:PeerEnv,login:Login,body:{repo?:string;kind?:string;title?:string}):Promise<Response> {
  if(body.kind!=='edit'&&body.kind!=='view')throw new HttpError(400,'Choose an edit link or a view link');
  const repo=await checkRepo(login.token,body.repo||'');
  if(!repo.permissions?.admin)throw new HttpError(403,'Only the report owner can create share links');
  const installation=await installationFor(login.token,repo.id),branch=repo.default_branch||'main',expires=Date.now()+LINK_LIFETIME;
  // Find out now, not when a friend opens the link, that access cannot be given.
  if(body.kind==='edit')try{await appToken(env,{installation,repoId:repo.id},{administration:'write'});}
    catch{throw new HttpError(403,'Aztex may not add collaborators yet. Approve its updated permissions on GitHub, then try again.');}
  const mark=`${MARK}${body.kind}-${expires}-${crypto.randomUUID().replaceAll('-','').slice(0,16)}`;
  const head=await gh<any>(login.token,`/repos/${repo.full_name}/git/ref/heads/${encodeURIComponent(branch)}`);
  await gh(login.token,`/repos/${repo.full_name}/git/refs`,{method:'POST',body:JSON.stringify({ref:`refs/${mark}`,sha:head.object.sha})});
  const share:Share={kind:body.kind,repo:repo.full_name,repoId:repo.id,branch,installation,mark,inviter:login.login,title:String(body.title||repo.full_name.split('/')[1]).slice(0,120),expires};
  const token=await new EncryptJWT({...share}).setProtectedHeader({alg:'dir',enc:'A256GCM'}).setExpirationTime(Math.floor(expires/1000)).encrypt(await shareKey(env));
  return json({token,kind:share.kind,expires,mark});
}
export async function describeShare(env:PeerEnv,body:any):Promise<Response> {
  const {share}=await open(env,body);
  return json({kind:share.kind,title:share.title,inviter:share.inviter,expires:share.expires});
}
export async function joinShare(env:PeerEnv,login:Login,body:any):Promise<Response> {
  const {share}=await open(env,body);
  if(share.kind!=='edit')throw new HttpError(403,'This link is for viewing only');
  const owner=await appToken(env,share,{administration:'write'}),person=encodeURIComponent(login.login);
  // Someone who already has access keeps it as it is.
  const current=await gh<any>(owner,`/repos/${share.repo}/collaborators/${person}/permission`).catch(error=>{if(error instanceof HttpError&&error.status===404)return null;throw error;});
  if(!['admin','maintain','write'].includes(current?.permission)){
    const invitation=await gh<any>(owner,`/repos/${share.repo}/collaborators/${person}`,{method:'PUT',body:JSON.stringify({permission:'push'})});
    // The person asked to join by opening the link and pressing the button.
    if(invitation?.id)try{await gh(login.token,`/user/repository_invitations/${Number(invitation.id)}`,{method:'PATCH'});}
      catch{return json({repo:share.repo,accept:`https://github.com/${share.repo}/invitations`});}
  }
  return json({repo:share.repo});
}
const reportFile=(path:string)=>!path.split('/').some(part=>part.startsWith('.'))&&!/\.(aux|log|synctex(?:\.gz)?|fls|fdb_latexmk|xdv|toc|bbl|blg)$/i.test(path);
export async function sharedFiles(env:PeerEnv,body:any):Promise<Response> {
  const {share,reader}=await open(env,body);
  const tree=await gh<any>(reader,`/repos/${share.repo}/git/trees/${encodeURIComponent(share.branch)}?recursive=1`);
  const preview=await gh<any>(reader,`/repos/${share.repo}/git/trees/${PREVIEW}`).catch(error=>{if(error instanceof HttpError&&(error.status===404||error.status===409))return {tree:[]};throw error;});
  const list=(entries:any[])=>entries.filter(entry=>entry.type==='blob').map(entry=>({path:entry.path,size:entry.size}));
  return json({title:share.title,inviter:share.inviter,expires:share.expires,commit:tree.sha,files:list(tree.tree).filter(file=>reportFile(file.path)).slice(0,500),preview:list(preview.tree).filter(file=>PREVIEW_FILES.has(file.path))});
}
export async function sharedFile(env:PeerEnv,body:any):Promise<Response> {
  const {share,reader}=await open(env,body),path=safePath(String(body.path||'')),preview=body.preview===true;
  if(preview?!PREVIEW_FILES.has(path):!reportFile(path))throw new HttpError(404,'File not found');
  const address=path.split('/').map(encodeURIComponent).join('/');
  // Passed straight through; it is neither read nor kept here.
  const response=await fetch(`https://api.github.com/repos/${share.repo}/contents/${address}?ref=${encodeURIComponent(preview?PREVIEW:share.branch)}`,{headers:{Authorization:`Bearer ${reader}`,Accept:'application/vnd.github.raw+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'VocalDive-Lab'}});
  if(!response.ok)throw new HttpError(response.status===404?404:502,response.status===404?'File not found':'GitHub could not send this file');
  return new Response(response.body,{headers:{'Content-Type':'application/octet-stream','Content-Security-Policy':"default-src 'none'; sandbox"}});
}
