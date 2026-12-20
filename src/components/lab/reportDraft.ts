import {openDB} from 'idb';
import JSZip from 'jszip';
import {isReportPath} from './gitProtocol';
import {chooseMainTexFile} from '../../services/AutomaticLaTeXCompiler';
import type {ReportProgressListener} from './reportProgress';
export interface DraftFile {path:string;content:string|ArrayBuffer;}
export interface ReportDraft {id:string;name:string;created:number;template?:string;files?:DraftFile[];}
export const templates=[
  {id:'article',name:'Article',description:'A minimal article with sections, equations and references.',tag:'LaTeX · 1 page'},
  {id:'math-notes',name:'Math notes',description:'Theorems, proofs and aligned equations.',tag:'LaTeX · Mathematics'},
  {id:'beamer',name:'Presentation',description:'A short Beamer presentation with slides and equations.',tag:'Beamer · Slides'},
  {id:'superconductor',name:'Physics laboratory report',description:'The complete superconductivity report with figures and Chinese fonts.',tag:'XeLaTeX · 80 MiB'},
] as const;
const ACTIVE='aztex-active-draft';
const database=()=>openDB('aztex-report-drafts',1,{upgrade(db){db.createObjectStore('drafts',{keyPath:'id'});}});
export async function saveReportDraft(input:Omit<ReportDraft,'id'|'created'>){
  const db=await database(),old=sessionStorage.getItem(ACTIVE),draft={...input,id:crypto.randomUUID(),created:Date.now()};
  try{await db.put('drafts',draft);sessionStorage.setItem(ACTIVE,draft.id);if(old&&old!==draft.id)await db.delete('drafts',old);return draft;}finally{db.close();}
}
export async function activeReportDraft():Promise<ReportDraft|undefined>{
  const id=sessionStorage.getItem(ACTIVE);if(!id)return;
  const db=await database();try{const draft=await db.get('drafts',id) as ReportDraft|undefined;if(draft&&Date.now()-draft.created<86400000)return draft;sessionStorage.removeItem(ACTIVE);await db.delete('drafts',id);}finally{db.close();}
}
export async function clearReportDraft(){const id=sessionStorage.getItem(ACTIVE);sessionStorage.removeItem(ACTIVE);if(id){const db=await database();try{await db.delete('drafts',id);}finally{db.close();}}}
export async function filesFromUpload(files:File[]):Promise<DraftFile[]>{
  const entries:{path:string;content:Uint8Array}[]=[];
  if(files.length===1&&/\.zip$/i.test(files[0].name)){
    if(files[0].size>100*1048576)throw new Error('Upload limit: 100 MiB.');
    const zip=await JSZip.loadAsync(await files[0].arrayBuffer()),items=Object.values(zip.files).filter(f=>!f.dir&&!/(^|\/)(__MACOSX|\.DS_Store)(\/|$)/.test(f.name));
    if(items.length>500||items.reduce((sum,f)=>sum+((f as any)._data?.uncompressedSize||0),0)>100*1048576)throw new Error('Report limit: 500 files and 100 MiB.');
    const prefix=items.length&&items.every(f=>f.name.startsWith(items[0].name.split('/')[0]+'/'))?items[0].name.split('/')[0]+'/':'';
    for(const entry of items){const path=entry.name.slice(prefix.length);if(entry.unsafeOriginalName&&entry.unsafeOriginalName!==entry.name)throw new Error('Archive contains an unsafe file path.');entries.push({path,content:await entry.async('uint8array')});}
  }else for(const file of files)entries.push({path:(file.webkitRelativePath||file.name),content:new Uint8Array(await file.arrayBuffer())});
  if(!entries.length||entries.length>500||entries.reduce((sum,f)=>sum+f.content.length,0)>100*1048576)throw new Error('Report limit: 500 files and 100 MiB.');
  const seen=new Set();const result:DraftFile[]=[];
  for(const entry of entries){if(/\.(aux|log|synctex(?:\.gz)?|fls|fdb_latexmk|xdv|toc|bbl|blg)$/i.test(entry.path))continue;if(!isReportPath(entry.path)||seen.has(entry.path)||entry.content.length>25*1048576)throw new Error('Use unique report file paths, with each file below 25 MiB. Hidden configuration files are not accepted.');seen.add(entry.path);result.push({path:entry.path,content:/\.(tex|ltx|latex|bib|sty|cls|bst|txt|csv|md)$/i.test(entry.path)?new TextDecoder().decode(entry.content):Uint8Array.from(entry.content).buffer});}
  if(!chooseMainTexFile(result.filter(f=>typeof f.content==='string') as {path:string;content:string}[]))throw new Error('The upload needs a LaTeX source file (.tex).');
  return result;
}
export async function seedDraft(draft:ReportDraft,projectId:string,onProgress?:ReportProgressListener){
  const [{fileStoreService},{seedReport}]=await Promise.all([import('../../services/FileStoreService'),import('./reportStarter')]);
  if(draft.template){await seedReport(`yjs:${projectId}`,onProgress,draft.template);return;}
  await fileStoreService.initialize(`yjs:${projectId}`);let completed=0;
  for(const file of draft.files||[]){onProgress?.({stage:'local',file:file.path,completed,total:draft.files!.length});
    if(file.path.includes('/'))await fileStoreService.createDirectoryPath(`/${file.path}`);
    await fileStoreService.storeFile({id:crypto.randomUUID(),name:file.path.split('/').pop()!,path:`/${file.path}`,type:'file',content:file.content,isBinary:typeof file.content!=='string',lastModified:Date.now()},{showConflictDialog:false});
    onProgress?.({stage:'local',file:file.path,completed:++completed,total:draft.files!.length});}
}
