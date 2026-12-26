// GitHub access tokens live only in the direct API client's memory, never browser storage.
// 'none' builds the single-machine edition: no GitHub features and no back end to call.
const api=import.meta.env?.VITE_LAB_API_URL;
export const LAB_API=api==='none'?'':(api||'https://lab-api.vocaldive.com').replace(/\/$/,'');
export const cloudRuntime:{user:null|{id:string;login:string;appSlug:string};projects:Set<string>}={user:null,projects:new Set()};
export const cloudProject=(docUrl:string)=>cloudRuntime.projects.has(docUrl.replace(/^yjs:/,''));
export const cloudWebsocket=()=>LAB_API.replace(/^http/,'ws');
export const repositoryKey=(id:string)=>`aztex-repository:${cloudRuntime.user?.id}:${id}`;
export const repositoryName=(id:string)=>localStorage.getItem(repositoryKey(id))||'';
export const peerSocket=(kind:'signal'|'events',id:string)=>`${cloudWebsocket()}/${kind}/${id}?repo=${encodeURIComponent(repositoryName(id))}`;
let projectTransport:((path:string,init:RequestInit)=>Promise<Response>)|undefined;
export const setProjectTransport=(transport:typeof projectTransport)=>{projectTransport=transport;};
export class CloudError extends Error {constructor(public status:number,message:string){super(message);}}
export async function cloudFetch(path:string,init:RequestInit={}):Promise<Response> {
  const response=projectTransport&&/^\/(projects|repositories)(\/|$)/.test(path)?await projectTransport(path,init):await fetch(`${LAB_API}${path}`,{...init,credentials:'include'});
  if(!response.ok){let message='Cloud request failed';try{message=(await response.json()).error||message;}catch{}throw new CloudError(response.status,message);}
  return response;
}
export async function cloudJSON<T=any>(path:string,body?:unknown):Promise<T> {
  return (await cloudFetch(path,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})).json();
}
