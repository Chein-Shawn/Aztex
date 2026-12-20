export interface LocalWorkspace {id:string;name:string;created:number;}
const KEY='aztex-local-workspaces-v1';
export function localWorkspaces():LocalWorkspace[]{try{return JSON.parse(localStorage.getItem(KEY)||'[]').filter((p:LocalWorkspace)=>/^[0-9a-f-]{36}$/.test(p.id)&&typeof p.name==='string');}catch{return [];}}
export const isLocalWorkspace=(id:string)=>localWorkspaces().some(p=>p.id===id);
export function rememberWorkspace(workspace:LocalWorkspace){const items=localWorkspaces();localStorage.setItem(KEY,JSON.stringify([workspace,...items.filter(p=>p.id!==workspace.id)]));}
