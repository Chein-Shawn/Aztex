import {readLastPdf,storeLastPdf,type LastPdfRecord,type LastPdf} from '../../services/LastPdfService';
import {CloudError} from './cloudRuntime';
import {bytes64,digest,from64,github} from './githubClient';

export const PREVIEW_REF='aztex/preview-v2',previewReadyEvent='aztex-last-pdf-ready';
const LIMIT=25*1024*1024;
const missing=(error:unknown)=>error instanceof CloudError&&[404,409].includes(error.status);
interface PreviewRecord extends LastPdfRecord {schema:2;kind:'aztex-preview';sourceCommit:string;mark:string;}
const newest=async(base:string)=>{try{return (await github(`${base}/git/ref/${PREVIEW_REF}`)).object.sha as string;}catch(error){if(missing(error))return null;throw error;}};
const listing=async(base:string,commit:string)=>Object.fromEntries((await github(`${base}/git/trees/${commit}`)).tree.map((entry:{path:string;sha:string})=>[entry.path,entry.sha])) as Record<string,string>;
const blob=async(base:string,sha:string)=>from64((await github(`${base}/git/blobs/${sha}`)).content);
async function readRecord(base:string,files:Record<string,string>):Promise<PreviewRecord|null>{
  if(!files['preview.json'])return null;
  const value=JSON.parse(new TextDecoder().decode(await blob(base,files['preview.json'])));
  return value?.schema===2&&value.kind==='aztex-preview'&&/^[a-f0-9]{40,64}$/.test(value.sourceCommit)?value:null;
}

/** Bind the PDF to a checked report commit and guard workspace changes. */
export async function savePreview(base:string,sourceCommit:string,current:()=>boolean,checkedPdf?:LastPdf):Promise<boolean>{
  const last=checkedPdf??await readLastPdf();
  if(!last||last.content.length>LIMIT||!current())return false;
  const mark=await digest(last.content),old=await newest(base);
  if(old){
    const saved=await readRecord(base,await listing(base,old));
    if(!saved)throw new Error('The PDF backup reference is already used by other data.');
    if(saved.mark===mark&&saved.sourceCommit===sourceCommit)return false;
  }
  const put=async(bytes:Uint8Array)=>(await github(`${base}/git/blobs`,{content:bytes64(bytes),encoding:'base64'})).sha as string;
  const {content,positions,...record}=last;
  const entries=[{path:'preview.json',sha:await put(new TextEncoder().encode(JSON.stringify({...record,schema:2,kind:'aztex-preview',sourceCommit,mark})))},{path:'preview.pdf',sha:await put(content)}];
  if(positions?.length)entries.push({path:'preview.synctex.gz',sha:await put(positions)});
  const tree=await github(`${base}/git/trees`,{tree:entries.map(entry=>({...entry,mode:'100644',type:'blob'}))});
  const commit=await github(`${base}/git/commits`,{message:'Aztex: latest PDF',tree:tree.sha,parents:old?[old]:[]});
  if(!current())return false;
  if(old)await github(`${base}/git/refs/${PREVIEW_REF}`,{sha:commit.sha,force:false},'PATCH');
  else await github(`${base}/git/refs`,{ref:`refs/${PREVIEW_REF}`,sha:commit.sha});
  return true;
}

export async function restorePreview(base:string,current:()=>boolean):Promise<boolean>{
  if(await readLastPdf())return false;
  const commit=await newest(base);if(!commit)return false;
  const files=await listing(base,commit),record=await readRecord(base,files);
  if(!record||!files['preview.pdf'])return false;
  const [content,positions]=await Promise.all([blob(base,files['preview.pdf']),files['preview.synctex.gz']?blob(base,files['preview.synctex.gz']):undefined]);
  if(await digest(content)!==record.mark||!current()||await readLastPdf()||!current())return false;
  const {schema,kind,sourceCommit,mark,...rest}=record;await storeLastPdf(rest,content,positions);
  document.dispatchEvent(new CustomEvent(previewReadyEvent));return true;
}

export async function newestPdf(base:string,limit=8*1024*1024):Promise<Uint8Array|null>{
  const commit=await newest(base);if(!commit)return null;
  const files=await listing(base,commit),record=await readRecord(base,files);
  if(!record||!files['preview.pdf']||record.bytes>limit)return null;
  const content=await blob(base,files['preview.pdf']);
  return content.length<=limit&&await digest(content)===record.mark?content:null;
}
