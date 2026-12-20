// Chrome's built-in model (the Prompt API, Gemini Nano). No install, no account,
// no API key, no network: the model runs on the reader's own machine.
//
// It is small, and its input quota is a few thousand tokens, so this never asks
// for a rewritten document. It asks for the smallest find/replace that fixes the
// error, in the shared contract, and verifies every block against the real file.
import {EDIT_CONTRACT,describeSources,parseContractReply,type ContractResult,type SourceFile} from './aiEditContract';

export type ChromeAIState='missing'|'unavailable'|'downloadable'|'downloading'|'available';

interface LanguageModelSession {
  prompt(input:string,options?:{signal?:AbortSignal}):Promise<string>;
  measureInputUsage?(input:string):Promise<number>;
  inputQuota?:number;
  destroy?():void;
}
interface LanguageModelApi {
  availability():Promise<string>;
  create(options?:Record<string,unknown>):Promise<LanguageModelSession>;
}
const api=():LanguageModelApi|undefined=>(globalThis as any).LanguageModel;

export const chromeAISupported=()=>Boolean(api());

export async function chromeAIState():Promise<ChromeAIState> {
  const model=api();
  if(!model)return 'missing';
  try {
    const state=await model.availability();
    return state==='available'||state==='downloadable'||state==='downloading'||state==='unavailable'?state:'unavailable';
  }catch{return 'unavailable';}
}

// Keep the files the compiler actually complained about; they are what the model needs.
export function rankSources(files:SourceFile[],log:string):SourceFile[] {
  const named=new Set<string>();
  for(const match of log.matchAll(/([\w./-]+\.(?:tex|ltx|sty|cls|bib))/gi))named.add(match[1].replace(/^\.?\//,''));
  const score=(file:SourceFile)=>{
    const path=file.path.replace(/^\.?\//,'');
    if(named.has(path))return 0;
    if(/^(main|report|thesis|paper)\.tex$/i.test(path))return 1;
    if(/\.tex$/i.test(path))return 2;
    return 3;
  };
  return [...files].sort((a,b)=>score(a)-score(b)||a.path.localeCompare(b.path));
}

async function fit(session:LanguageModelSession,build:(files:SourceFile[])=>string,files:SourceFile[]):Promise<{text:string;used:SourceFile[]}> {
  const quota=session.inputQuota;
  let chosen=files;
  for(;;) {
    const text=build(chosen);
    if(!quota||!session.measureInputUsage)return {text,used:chosen};
    let usage=0;
    try{usage=await session.measureInputUsage(text);}catch{return {text,used:chosen};}
    // Leave room for the reply.
    if(usage<=quota*0.7||chosen.length<=1)return {text,used:chosen};
    chosen=chosen.slice(0,chosen.length-1);
  }
}

export interface ChromeAIRequest {
  files:SourceFile[];
  log:string;
  request?:string;
  // Engine and file inventory: the causes that are not in the source.
  context?:string;
  signal?:AbortSignal;
  onDownload?(fraction:number):void;
}

export async function chromeAIRepair({files,log,request,context,signal,onDownload}:ChromeAIRequest):Promise<ContractResult> {
  const model=api();
  if(!model)throw new Error('This browser has no built-in AI model.');
  const session=await model.create({
    initialPrompts:[{role:'system',content:EDIT_CONTRACT}],
    signal,
    monitor:onDownload?(monitor:any)=>monitor.addEventListener('downloadprogress',(event:any)=>onDownload(event.loaded??0)):undefined,
  });
  try {
    const ranked=rankSources(files,log);
    // The tail of the log holds the errors; the banner at the top is noise.
    const tail=log.slice(-4000);
    const build=(chosen:SourceFile[])=>[
      request?.trim()?`Request: ${request.trim()}`:'Fix the LaTeX compilation errors below.',
      ...(context?[context]:[]),
      '',
      'Compiler log (end):',
      tail,
      '',
      'Report source:',
      describeSources(chosen),
    ].join('\n');
    const {text,used}=await fit(session,build,ranked);
    const reply=await session.prompt(text,{signal});
    const result=parseContractReply(reply,used);
    if(!result.edits.length&&result.rejected.length) {
      // One retry: a rejected block is usually retyped context, and saying so fixes it.
      const retry=await session.prompt(`Those edits were refused: ${result.rejected.join('; ')}. Copy the FIND lines exactly from the file shown above. Reply again in the same format.`,{signal});
      const second=parseContractReply(retry,used);
      if(second.edits.length)return second;
      return {...second,rejected:[...result.rejected,...second.rejected]};
    }
    return result;
  } finally {session.destroy?.();}
}
