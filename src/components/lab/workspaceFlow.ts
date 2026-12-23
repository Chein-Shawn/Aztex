export interface WorkspaceIntent {kind:'create'|'connect';title?:string;repository?:string;createdRepository?:string;/** Wait for the reader; do not continue by itself. */paused?:boolean;started:number;}
const KEY='aztex-workspace-intent';
export const saveWorkspaceIntent=(intent:Omit<WorkspaceIntent,'started'>)=>sessionStorage.setItem(KEY,JSON.stringify({...intent,started:Date.now()}));
export function readWorkspaceIntent():WorkspaceIntent|null{
  try{const value=JSON.parse(sessionStorage.getItem(KEY)||'null');if(!value||!['create','connect'].includes(value.kind)||!Number.isFinite(value.started)||Date.now()-value.started>30*60000||value.started>Date.now()+60000)return null;
    for(const key of ['title','repository','createdRepository'])if(value[key]!==undefined&&typeof value[key]!=='string')return null;
    return value;}catch{return null;}
}
// A report that failed or was cancelled is not opened again behind the reader's back.
export const pauseWorkspaceIntent=()=>{const intent=readWorkspaceIntent();if(intent)saveWorkspaceIntent({...intent,paused:true});};
export const clearWorkspaceIntent=()=>sessionStorage.removeItem(KEY);
export function consumeGithubReturn(){
  const url=new URL(location.href),returned=url.searchParams.has('installation_id')||url.searchParams.get('auth')==='complete';
  if(returned){for(const key of ['installation_id','setup_action','auth','state'])url.searchParams.delete(key);history.replaceState(null,'',url.pathname+url.search+url.hash);}
  return returned;
}
export const githubInstallationUrl=(slug:string)=>`https://github.com/apps/${encodeURIComponent(slug)}/installations/new`;
export const safeRepository=(value:string)=>{
  const text=value.trim().replace(/^https:\/\/github\.com\//,'').replace(/\/$/,'').replace(/\.git$/,'');
  if(!/^[\w.-]+\/[\w.-]+$/.test(text))throw new Error('Enter a GitHub repository URL or owner/repository.');return text;
};
