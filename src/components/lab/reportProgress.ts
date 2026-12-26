import {CloudError} from './cloudRuntime';
import engine from '../../../cloud/engine/host.json';
import published from '../../../cloud/engine/templates.json';
export type SetupStage='verify'|'inspect'|'lock'|'template'|'unpack'|'local'|'restore'|'download'|'upload'|'backup'|'finish';
export interface ReportProgress {stage:SetupStage;completed?:number;total?:number;loadedBytes?:number;totalBytes?:number;file?:string;firstOpening?:boolean;message?:string;/** The report is being written to GitHub; stopping now could leave it half done. */final?:boolean;}
export const setupSteps=[
  {label:'Check GitHub access',stages:['verify']},
  {label:'Read report status',stages:['inspect','lock']},
  {label:'Prepare report files',stages:['template','unpack','local','restore','download']},
  {label:'Confirm GitHub backup',stages:['upload','backup']},
  {label:'Open editor',stages:['finish']},
];
export type ReportProgressListener=(progress:ReportProgress)=>void;
export const setupLabels:Record<SetupStage,string>={verify:'Checking GitHub access',inspect:'Reading repository',lock:'Reserving report setup',template:'Downloading report template',unpack:'Extracting report template',local:'Saving files on this device',restore:'Restoring shared report',download:'Downloading report files',upload:'Uploading report files to GitHub',backup:'Creating Git backup',finish:'Preparing editor'};
export class ReportSetupError extends CloudError {
  /** Why it stopped, where the reader can do something about it. */
  reason?:'reserved'|'empty';
  constructor(message:string,public progress:ReportProgress,public retryAt?:number,status=0,reason?:'reserved'|'empty'){super(status,message);this.reason=reason;}
}
export class OpeningCancelled extends Error {constructor(){super('Opening was cancelled.');this.name='OpeningCancelled';}}
export async function waitForLocalStorage<T>(task:Promise<T>,timeoutMs=30000):Promise<T>{
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{return await Promise.race([task,new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new Error('Local report storage did not respond. Check browser storage permission and available disk space, then retry.')),timeoutMs);})]);}
  finally{clearTimeout(timer);}
}

// Large templates come from the faster host first; the site's own copy is the fallback.
export async function fetchTemplate(template:string,onProgress?:ReportProgressListener):Promise<Uint8Array>{
  const expected=import.meta.env?.VITE_AZTEX_SELF_HOSTED==='1'?undefined:(published as Record<string,string>)[template];
  if(expected)try{
    const bytes=await downloadTemplate(`${engine.base}/tpl/${expected}.zip`,onProgress,20000);
    const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes as Uint8Array<ArrayBuffer>))].map(value=>value.toString(16).padStart(2,'0')).join('');
    if(hash===expected)return bytes;
  }catch{/* The copy below works without the faster host. */}
  return downloadTemplate(`${__BASE_PATH__}/templates/${template}.zip`,onProgress);
}
// Report actual downloaded bytes; the timer detects a stalled connection, not a slow but progressing one.
export async function downloadTemplate(url:string,onProgress?:ReportProgressListener,stalledMs=60000):Promise<Uint8Array>{
  const controller=new AbortController();let timer:ReturnType<typeof setTimeout>;
  const reset=()=>{clearTimeout(timer);timer=setTimeout(()=>controller.abort(new Error('Template download stalled for one minute. Check your connection and retry.')),stalledMs);};
  reset();
  try{
    const response=await fetch(url,{signal:controller.signal});
    if(!response.ok)throw new Error(`Report template download failed (HTTP ${response.status}). Please retry.`);
    const totalBytes=Number(response.headers.get('Content-Length'))||undefined;
    if(!response.body){const bytes=new Uint8Array(await response.arrayBuffer());onProgress?.({stage:'template',loadedBytes:bytes.length,totalBytes:bytes.length});return bytes;}
    const reader=response.body.getReader(),chunks:Uint8Array[]=[];let loadedBytes=0;
    while(true){const {value,done}=await reader.read();if(done)break;reset();loadedBytes+=value.length;
      if(loadedBytes>120*1024*1024){await reader.cancel();throw new Error('The report template exceeds 120 MiB.');}
      chunks.push(value);onProgress?.({stage:'template',loadedBytes,totalBytes});}
    const bytes=new Uint8Array(loadedBytes);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}return bytes;
  }finally{clearTimeout(timer!);}
}
