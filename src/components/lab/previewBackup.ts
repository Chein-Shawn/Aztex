// The last PDF travels with the report on a branch of its own. That branch only
// ever holds the newest one, so pictures do not pile up in the report's history.
import {readLastPdf,storeLastPdf,type LastPdfRecord} from '../../services/LastPdfService';
import {CloudError} from './cloudRuntime';
import {bytes64,digest,from64,github} from './githubClient';
export const PREVIEW_BRANCH='aztex-preview',previewReadyEvent='aztex-last-pdf-ready';
const LIMIT=25*1024*1024,sent=new Map<string,string>();
const missing=(error:unknown)=>error instanceof CloudError&&[404,409].includes(error.status);
const newest=async(base:string)=>{try{return (await github(`${base}/git/ref/heads/${PREVIEW_BRANCH}`)).object.sha as string;}catch(error){if(missing(error))return null;throw error;}};
export async function savePreview(base:string):Promise<boolean>{
  const last=await readLastPdf();if(!last||last.content.length>LIMIT)return false;
  const mark=await digest(last.content);if(sent.get(base)===mark)return false;
  const put=async(bytes:Uint8Array)=>(await github(`${base}/git/blobs`,{content:bytes64(bytes),encoding:'base64'})).sha as string;
  const {content,positions,...record}=last,old=await newest(base);
  if(old){const saved=await readRecord(base).catch(()=>null);if(saved?.mark===mark){sent.set(base,mark);return false;}}
  const entries=[{path:'preview.json',sha:await put(new TextEncoder().encode(JSON.stringify({...record,mark})))},{path:'preview.pdf',sha:await put(content)}];
  if(positions?.length)entries.push({path:'preview.synctex.gz',sha:await put(positions)});
  const tree=await github(`${base}/git/trees`,{tree:entries.map(entry=>({...entry,mode:'100644',type:'blob'}))});
  const commit=await github(`${base}/git/commits`,{message:'Aztex: latest PDF',tree:tree.sha,parents:[]});
  // Only this branch is ever replaced; the report's own history is never touched.
  if(old)await github(`${base}/git/refs/heads/${PREVIEW_BRANCH}`,{sha:commit.sha,force:true},'PATCH');
  else await github(`${base}/git/refs`,{ref:`refs/heads/${PREVIEW_BRANCH}`,sha:commit.sha});
  sent.set(base,mark);return true;
}
const listing=async(base:string)=>Object.fromEntries((await github(`${base}/git/trees/${PREVIEW_BRANCH}`)).tree.map((entry:{path:string;sha:string})=>[entry.path,entry.sha])) as Record<string,string>;
const blob=async(base:string,sha:string)=>from64((await github(`${base}/git/blobs/${sha}`)).content);
async function readRecord(base:string,files?:Record<string,string>){
  const list=files??await listing(base);if(!list['preview.json'])return null;
  return JSON.parse(new TextDecoder().decode(await blob(base,list['preview.json']))) as LastPdfRecord&{mark:string};
}
export async function restorePreview(base:string,current:()=>boolean):Promise<boolean>{
  if(await readLastPdf())return false;
  let files:Record<string,string>;try{files=await listing(base);}catch(error){if(missing(error))return false;throw error;}
  const record=await readRecord(base,files);if(!record||!files['preview.pdf'])return false;
  const [content,positions]=await Promise.all([blob(base,files['preview.pdf']),files['preview.synctex.gz']?blob(base,files['preview.synctex.gz']):undefined]);
  // Another report may have been opened, or this one compiled, in the meantime.
  if(await digest(content)!==record.mark||!current()||await readLastPdf()||!current())return false;
  const {mark,...rest}=record;await storeLastPdf(rest,content,positions);sent.set(base,mark);
  document.dispatchEvent(new CustomEvent(previewReadyEvent));return true;
}
/** The newest saved PDF of a report that is not open, for its picture on the home page. */
export async function newestPdf(base:string,limit=8*1024*1024):Promise<Uint8Array|null>{
  try{
    const file=(await github(`${base}/git/trees/${PREVIEW_BRANCH}`)).tree.find((entry:{path:string;sha:string;size:number})=>entry.path==='preview.pdf');
    return file&&file.size<=limit?await blob(base,file.sha):null;
  }catch(error){if(missing(error))return null;throw error;}
}
