// Aztex and TeXlyre export a whole workspace, not one report: every report sits in
// its own folder, next to its history and the records that describe it. Uploading
// that file should give the report back.
import type JSZip from 'jszip';
import {isReportPath} from './gitProtocol';
import {readBoundedZip,validateZip,ZIP_METADATA_LIMIT,type ZipBudget} from '../../utils/boundedZip';
export interface ArchivedReport {name:string;mainFile?:string;/** Report path → the entry in the archive that holds it. */files:Map<string,string>;}
interface FileRecord {path:string;type:'file'|'directory';documentId?:string;isDeleted?:boolean;}
const GENERATED=/\.(aux|log|synctex(?:\.gz)?|fls|fdb_latexmk|xdv|toc|bbl|blg)$/i;
const list=(value:unknown):any[]=>Array.isArray(value)?value:[];
export const isWorkspaceArchive=(zip:JSZip)=>Boolean(zip.file('manifest.json')&&zip.file('projects.json'));
export async function reportsInArchive(zip:JSZip,budget:ZipBudget={expanded:0}):Promise<ArchivedReport[]>{
  validateZip(zip);
  const read=async(...paths:string[])=>{for(const path of paths){const entry=zip.file(path);if(entry){const bytes=await readBoundedZip(entry,budget,ZIP_METADATA_LIMIT);try{return JSON.parse(new TextDecoder().decode(bytes));}catch{}}}return undefined;};
  const reports:ArchivedReport[]=[];
  for(const project of list(await read('projects.json')).slice(0,200)){
    if(!project||!/^[\w-]{1,80}$/.test(String(project.id)))continue;
    const root=`projects/${project.id}/`,files=new Map<string,string>(),used=new Set<string>();
    const records=list(await read(`${root}files/.texlyre_metadata.json`,`${root}files/metadata.json`)) as FileRecord[];
    const add=(path:string,entry:string)=>{const clean=path.replace(/^\/+/,'');if(zip.file(entry)&&isReportPath(clean)&&!GENERATED.test(clean)&&!files.has(clean))files.set(clean,entry);};
    for(const record of records){
      if(record?.type!=='file'||record.isDeleted||typeof record.path!=='string')continue;
      // A file being edited together keeps its newest text with the document.
      const live=`${root}documents/${record.documentId}.txt`;
      if(record.documentId)used.add(String(record.documentId));
      add(record.path,record.documentId&&zip.file(live)?live:`${root}files/${record.path.replace(/^\/+/,'')}`);
    }
    // Files the records forgot, and text whose file is gone, are still the author's work.
    zip.folder(`${root}files`)?.forEach((path,entry)=>{if(!entry.dir&&path!=='metadata.json')add(path,entry.name);});
    for(const document of list(await read(`${root}documents/.texlyre_metadata.json`,`${root}documents/metadata.json`)))
      if(document?.id&&!used.has(String(document.id))&&/\.(tex|bib|sty|cls|txt|md)$/i.test(String(document.name||'')))add(String(document.name),`${root}documents/${document.id}.txt`);
    if([...files.keys()].some(path=>/\.(tex|ltx|latex)$/i.test(path)))reports.push({name:String(project.name||'').slice(0,100),mainFile:typeof project.mainFile==='string'?project.mainFile.replace(/^\/+/,''):undefined,files});
  }
  return reports;
}
