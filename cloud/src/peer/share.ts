// Share links. Nothing is stored here: a link is an encrypted note, and it works
// only while its mark (a Git ref) still exists in the owner's own repository.
import {EncryptJWT,jwtDecrypt} from 'jose';
import {checkRepo,gh,installationFor,installationToken} from '../github';
import {HttpError,json,safePath,unbase64,type Login} from '../model';
import type {PeerEnv} from './index';
export const LINK_LIFETIME=86400000,MARK='aztex/share/',PREVIEW='aztex/preview-v2';
const PREVIEW_FILES=new Set(['preview.json','preview.pdf','preview.synctex.gz']);
export interface Share {kind:'edit'|'view';repo:string;repoId:number;branch:string;installation:number;mark:string;inviter:string;title:string;expires:number;schema?:2;commit?:string;}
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
  if(share.kind==='view'&&(share.schema!==2||!share.commit))throw gone();
  const reader=await appToken(env,share,{contents:'read'});
  try{
    // GitHub answers a missing ref with its near matches, so compare the name.
    const ref=await gh<any>(reader,`/repos/${share.repo}/git/ref/${share.mark}`);if(ref?.ref!==`refs/${share.mark}`||(share.commit&&ref.object?.sha!==share.commit))throw gone();
  }catch(error){if(error instanceof HttpError&&error.status===404)throw gone();throw error;}
  return {share,reader};
}
export async function createShare(env:PeerEnv,login:Login,body:{repo?:string;kind?:string;title?:string;commit?:string}):Promise<Response> {
  if(body.kind!=='edit'&&body.kind!=='view')throw new HttpError(400,'Choose an edit link or a view link');
  const repo=await checkRepo(login.token,body.repo||'');
  if(!repo.permissions?.admin)throw new HttpError(403,'Only the report owner can create share links');
  const installation=await installationFor(login.token,repo.id),branch=repo.default_branch||'main',expires=Date.now()+LINK_LIFETIME;
  // Find out now, not when a friend opens the link, that access cannot be given.
  if(body.kind==='edit')try{await appToken(env,{installation,repoId:repo.id},{administration:'write'});}
    catch{throw new HttpError(403,'Aztex may not add collaborators yet. Approve its updated permissions on GitHub, then try again.');}
  const mark=`${MARK}${body.kind}-${expires}-${crypto.randomUUID().replaceAll('-','').slice(0,16)}`;
  const head=await gh<any>(login.token,`/repos/${repo.full_name}/git/ref/heads/${encodeURIComponent(branch)}`);
  if(body.commit&&body.commit!==head.object.sha)throw new HttpError(409,'The report changed while preparing the share link. Retry.');
  const commit=body.kind==='view'?await shareSnapshot(login.token,repo.full_name,head.object.sha):head.object.sha;
  await gh(login.token,`/repos/${repo.full_name}/git/refs`,{method:'POST',body:JSON.stringify({ref:`refs/${mark}`,sha:commit})});
  const share:Share={schema:2,commit,kind:body.kind,repo:repo.full_name,repoId:repo.id,branch,installation,mark,inviter:login.login,title:String(body.title||repo.full_name.split('/')[1]).slice(0,120),expires};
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
interface TreeEntry {path:string;sha:string;mode:string;type:string;size:number;}
const regular=(entry:TreeEntry)=>entry.type==='blob'&&['100644','100755'].includes(entry.mode);
async function tree(token:string,repo:string,commit:string):Promise<TreeEntry[]>{
  const result=await gh<any>(token,`/repos/${repo}/git/trees/${commit}?recursive=1`);
  if(result.truncated||!Array.isArray(result.tree))throw new HttpError(413,'The report file list is too large.');
  return result.tree;
}
async function record(token:string,repo:string,entries:TreeEntry[],path:string):Promise<any>{
  const entry=entries.find(entry=>entry.path===path&&regular(entry));
  if(!entry||entry.size>1048576)return null;
  const data=await gh<any>(token,`/repos/${repo}/git/blobs/${entry.sha}`);
  if(data.encoding!=='base64'||typeof data.content!=='string'||data.content.length>1500000)return null;
  try{return JSON.parse(new TextDecoder().decode(unbase64(data.content)));}catch{return null;}
}
async function shareSnapshot(token:string,repo:string,commit:string):Promise<string>{
  const entries=await tree(token,repo,commit),manifest=await record(token,repo,entries,'.vocaldive/project.json');
  if(manifest?.schema!==2||!Array.isArray(manifest.files)||!manifest.files.length||manifest.files.length>500)throw new HttpError(409,'Back up the latest changes before sharing.');
  const selected:TreeEntry[]=[],seen=new Set<string>();
  for(const file of manifest.files){
    const entry=entries.find(entry=>entry.path===file.path);
    if(typeof file.path!=='string'||safePath(file.path)!==file.path||!reportFile(file.path)||seen.has(file.path)||!entry||!regular(entry)||entry.sha!==file.sha||entry.size>25*1048576)throw new HttpError(409,'Back up the latest changes before sharing.');
    seen.add(file.path);selected.push(entry);
  }
  if(selected.reduce((sum,entry)=>sum+entry.size,0)>100*1048576)throw new HttpError(413,'Report limit: 100 MiB.');
  let previewCommit:string|undefined;
  try{previewCommit=(await gh<any>(token,`/repos/${repo}/git/ref/${PREVIEW}`)).object.sha;}catch(error){if(!(error instanceof HttpError&&[404,409].includes(error.status)))throw error;}
  if(previewCommit){
    const preview=await tree(token,repo,previewCommit),saved=await record(token,repo,preview,'preview.json');
    if(saved?.schema===2&&saved.kind==='aztex-preview'&&saved.sourceCommit===commit){
      for(const entry of preview)if(PREVIEW_FILES.has(entry.path)&&regular(entry)&&entry.size<=25*1048576)selected.push({...entry,path:`.aztex-share/${entry.path}`});
    }
  }
  const snapshotTree=await gh<any>(token,`/repos/${repo}/git/trees`,{method:'POST',body:JSON.stringify({tree:selected.map(({path,sha,mode})=>({path,sha,mode,type:'blob'}))})});
  return (await gh<any>(token,`/repos/${repo}/git/commits`,{method:'POST',body:JSON.stringify({message:'Aztex: shared report snapshot',tree:snapshotTree.sha,parents:[]})})).sha;
}
export async function sharedFiles(env:PeerEnv,body:any):Promise<Response> {
  const {share,reader}=await open(env,body);
  if(share.kind!=='view')throw new HttpError(403,'Sign in to join this report.');
  const entries=await tree(reader,share.repo,share.commit!);
  const list=entries.filter(regular).map(entry=>({path:entry.path,size:entry.size}));
  return json({title:share.title,inviter:share.inviter,expires:share.expires,commit:share.commit,files:list.filter(file=>reportFile(file.path)),preview:list.filter(file=>file.path.startsWith('.aztex-share/')&&PREVIEW_FILES.has(file.path.slice(13))).map(file=>({...file,path:file.path.slice(13)}))});
}
export async function sharedFile(env:PeerEnv,body:any):Promise<Response> {
  const {share,reader}=await open(env,body),path=safePath(String(body.path||'')),preview=body.preview===true;
  if(share.kind!=='view')throw new HttpError(403,'Sign in to join this report.');
  if(preview?!PREVIEW_FILES.has(path):!reportFile(path))throw new HttpError(404,'File not found');
  const address=preview?`.aztex-share/${path}`:path;
  const entry=(await tree(reader,share.repo,share.commit!)).find(entry=>entry.path===address&&regular(entry));
  if(!entry)throw new HttpError(404,'File not found');
  // Passed straight through; it is neither read nor kept here.
  const response=await fetch(`https://api.github.com/repos/${share.repo}/git/blobs/${entry.sha}`,{headers:{Authorization:`Bearer ${reader}`,Accept:'application/vnd.github.raw+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'VocalDive-Lab'}});
  if(!response.ok)throw new HttpError(response.status===404?404:502,response.status===404?'File not found':'GitHub could not send this file');
  return new Response(response.body,{headers:{'Content-Type':'application/octet-stream','Content-Security-Policy':"default-src 'none'; sandbox"}});
}
