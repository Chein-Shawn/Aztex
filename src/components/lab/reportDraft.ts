import {openDB} from 'idb';
import JSZip from 'jszip';
import {isReportPath} from './gitProtocol';
import {isWorkspaceArchive,reportsInArchive} from './workspaceArchive';
import {chooseMainTexFile} from '../../services/AutomaticLaTeXCompiler';
import type {ReportProgressListener} from './reportProgress';
export interface DraftFile {path:string;content:string|ArrayBuffer;}
export interface ReportDraft {id:string;name:string;created:number;template?:string;files?:DraftFile[];workspaceId?:string;snapshot?:import('./localWorkspace').WorkspaceSnapshot;}
export const templates=[
  {id:'article',name:'Article',description:'A minimal article with sections, equations and references.',tag:'LaTeX · 1 page'},
  {id:'math-notes',name:'Math notes',description:'Theorems, proofs and aligned equations.',tag:'LaTeX · Mathematics'},
  {id:'beamer',name:'Presentation',description:'A short Beamer presentation with slides and equations.',tag:'Beamer · Slides'},
  {id:'superconductor',name:'Physics laboratory report',description:'The complete superconductivity report with figures and Chinese fonts.',tag:'XeLaTeX · 20 MB'},
] as const;
const ACTIVE='aztex-active-draft';
const database=()=>openDB('aztex-report-drafts',1,{upgrade(db){db.createObjectStore('drafts',{keyPath:'id'});}});
export async function saveReportDraft(input:Omit<ReportDraft,'id'|'created'>){
  const db=await database(),draft={...input,id:crypto.randomUUID(),created:Date.now()};
  try{await db.put('drafts',draft);sessionStorage.setItem(ACTIVE,draft.id);localStorage.setItem(ACTIVE,draft.id);return draft;}finally{db.close();}
}
export async function activeReportDraft():Promise<ReportDraft|undefined>{
  const id=sessionStorage.getItem(ACTIVE)||localStorage.getItem(ACTIVE);if(!id)return;
  const db=await database();try{return await db.get('drafts',id) as ReportDraft|undefined;}finally{db.close();}
}
export async function clearReportDraft(){const id=sessionStorage.getItem(ACTIVE)||localStorage.getItem(ACTIVE);sessionStorage.removeItem(ACTIVE);localStorage.removeItem(ACTIVE);if(id){const db=await database();try{await db.delete('drafts',id);}finally{db.close();}}}
/** The archive holds several reports; the reader says which one to open. */
export class SeveralReports extends Error {constructor(public names:string[]){super('This archive holds several reports. Choose one to open.');}}
export interface Upload {files:DraftFile[];name?:string;}
// Folders and files that computers and editors add on their own; never part of a report.
const CLUTTER=/(^|\/)(__MACOSX|\.DS_Store|Thumbs\.db|desktop\.ini|\.git|\.gitignore|\.gitattributes|\.vscode|\.idea|\.latexmkrc|\.texlyre_metadata\.json|\.vocaldive|\.aztex)(\/|$)/i;
const TRAVERSAL=/(^|\/)\.\.?(\/|$)/;
export async function filesFromUpload(files:File[],choice?:number):Promise<DraftFile[]>{return (await readUpload(files,choice)).files;}
export async function readUpload(files:File[],choice?:number):Promise<Upload>{
  let title:string|undefined;
  const entries:{path:string;content:Uint8Array}[]=[];
  if(files.length===1&&/\.zip$/i.test(files[0].name)){
    if(files[0].size>100*1048576)throw new Error('Upload limit: 100 MiB.');
    const zip=await JSZip.loadAsync(await files[0].arrayBuffer()),all=Object.values(zip.files).filter(f=>!f.dir);
    // Checked before anything is set aside, so a hidden name cannot hide an unsafe path.
    if(all.some(f=>f.unsafeOriginalName&&f.unsafeOriginalName!==f.name||TRAVERSAL.test(f.name)||f.name.startsWith('/')||f.name.includes('\\')))throw new Error('Archive contains an unsafe file path.');
    let renamed:Map<string,string>|undefined,items=all.filter(f=>!CLUTTER.test(f.name));
    if(isWorkspaceArchive(zip)){
      const reports=await reportsInArchive(zip);
      if(!reports.length)throw new Error('This Aztex export has no LaTeX report in it.');
      if(reports.length>1&&choice===undefined)throw new SeveralReports(reports.map((report,index)=>report.name||`#${index+1}`));
      const report=reports[choice??0];if(!report)throw new Error('Choose one of the reports in the archive.');
      title=report.name||undefined;renamed=new Map([...report.files].map(([path,entry])=>[entry,path]));items=[...report.files.values()].map(name=>zip.file(name)!);
    }
    if(items.length>500||items.reduce((sum,f)=>sum+((f as any)._data?.uncompressedSize||0),0)>100*1048576)throw new Error('Report limit: 500 files and 100 MiB.');
    const prefix=!renamed&&items.length&&items.every(f=>f.name.startsWith(items[0].name.split('/')[0]+'/'))?items[0].name.split('/')[0]+'/':'';
    let expanded=0;
    for(const entry of items){const path=renamed?.get(entry.name)??entry.name.slice(prefix.length);
      // Validate traversal even for files we discard, then skip compiler output.
      if(!isReportPath(path.replace(/\.(aux|log|synctex(?:\.gz)?|fls|fdb_latexmk|xdv|toc|bbl|blg)$/i,'.tex')))throw new Error('Archive contains an unsafe file path.');
      if(/\.(aux|log|synctex(?:\.gz)?|fls|fdb_latexmk|xdv|toc|bbl|blg)$/i.test(path))continue;
      const content=await new Promise<Uint8Array>((resolve,reject)=>{
        let size=0;const chunks:Uint8Array[]=[];
        // JSZip exposes this browser stream API at runtime but omits it from JSZipObject's TS declaration.
        const stream=(entry as unknown as {internalStream(type:'uint8array'):{on(name:string,listener:(value:any)=>void):void;pause():void;resume():void}}).internalStream('uint8array');
        stream.on('data',(chunk:Uint8Array)=>{size+=chunk.length;expanded+=chunk.length;if(size>25*1048576||expanded>100*1048576){stream.pause();reject(new Error('Report limit: 100 MiB total and 25 MiB per file.'));return;}chunks.push(chunk);});
        stream.on('error',reject);stream.on('end',()=>{const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}resolve(bytes);});stream.resume();
      });entries.push({path,content});}
  }else {
    if(files.length>500||files.some(file=>file.size>25*1048576)||files.reduce((sum,file)=>sum+file.size,0)>100*1048576)throw new Error('Report limit: 500 files, 100 MiB total and 25 MiB per file.');
    for(const file of files.filter(file=>!CLUTTER.test(file.webkitRelativePath||file.name)))entries.push({path:(file.webkitRelativePath||file.name),content:new Uint8Array(await file.arrayBuffer())});
  }
  if(!entries.length||entries.length>500||entries.reduce((sum,f)=>sum+f.content.length,0)>100*1048576)throw new Error('Report limit: 500 files and 100 MiB.');
  const seen=new Set();const result:DraftFile[]=[];
  for(const entry of entries){if(/\.(aux|log|synctex(?:\.gz)?|fls|fdb_latexmk|xdv|toc|bbl|blg)$/i.test(entry.path))continue;if(!isReportPath(entry.path)||seen.has(entry.path)||entry.content.length>25*1048576)throw new Error('Use unique report file paths, with each file below 25 MiB. Hidden configuration files are not accepted.');seen.add(entry.path);result.push({path:entry.path,content:/\.(tex|ltx|latex|bib|sty|cls|bst|txt|csv|md)$/i.test(entry.path)?new TextDecoder().decode(entry.content):Uint8Array.from(entry.content).buffer});}
  if(!chooseMainTexFile(result.filter(f=>typeof f.content==='string') as {path:string;content:string}[]))throw new Error('The upload needs a LaTeX source file (.tex).');
  return {files:result,name:title};
}
export async function seedDraft(draft:ReportDraft,projectId:string,onProgress?:ReportProgressListener){
  if(draft.snapshot){const {restoreWorkspaceSnapshot}=await import('./localWorkspace');await restoreWorkspaceSnapshot(projectId,draft.snapshot,onProgress);return;}
  const [{fileStoreService},{seedReport}]=await Promise.all([import('../../services/FileStoreService'),import('./reportStarter')]);
  if(draft.template){await seedReport(`yjs:${projectId}`,onProgress,draft.template);return;}
  await fileStoreService.initialize(`yjs:${projectId}`);let completed=0;
  for(const file of draft.files||[]){onProgress?.({stage:'local',file:file.path,completed,total:draft.files!.length});
    if(file.path.includes('/'))await fileStoreService.createDirectoryPath(`/${file.path}`);
    await fileStoreService.storeFile({id:crypto.randomUUID(),name:file.path.split('/').pop()!,path:`/${file.path}`,type:'file',content:file.content,isBinary:typeof file.content!=='string',lastModified:Date.now()},{showConflictDialog:false});
    onProgress?.({stage:'local',file:file.path,completed:++completed,total:draft.files!.length});}
}
