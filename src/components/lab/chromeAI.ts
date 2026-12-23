// Chrome's built-in model (the Prompt API, Gemini Nano). No install, no account,
// no API key, no network: the model runs on the reader's own machine.
//
// It is small, and its input quota is a few thousand tokens, so this never asks
// for a rewritten document. It asks for the smallest find/replace that fixes the
// error, addressed by original line numbers, and verifies bounds before review.
import {type ContractResult,type SourceFile} from './aiEditContract';
import {describePack,packSources,PARTIAL_NOTE,type Pack} from './contextPack';
import type {RepairJob} from './repairPrompt';
import {addChange,toEdits,type Change} from './sourceChanges';

// A small local model need not reproduce an exact FIND block. Line numbers are
// against the immutable source snapshot; the existing apply step still compares
// the whole base with the live document before accepting a reviewed edit.
export const LINE_CONTRACT = `Repair LaTeX with the smallest change. Source lines have line numbers.
Reply with a short explanation, then exactly this format (no Markdown):
<<<EDIT main.tex 3 3
replacement text for line 3, without the line number
<<<END
Use the actual file path and inclusive start/end line numbers. Replace only those
original lines. Keep all surrounding lines unchanged. You may use several
non-overlapping blocks. Never change data or conclusions. For advice without an
edit, write <<<NOTES on a line, then advice, then <<<END on a line.
Example: to fix line 3 containing The result is $\\fra{1}{2}$., reply:
<<<EDIT main.tex 3 3
The result is $\\frac{1}{2}$.
<<<END`;
const cleanPath=(path:string)=>path.trim().replace(/^\.?\//,'');
export function parseLineReply(reply:string,files:SourceFile[]):ContractResult {
  const source=new Map(files.map(file=>[cleanPath(file.path),file.content]));
  const rejected:string[]=[],pending=new Map<string,{start:number;end:number;body:string}[]>();
  const text=reply.replace(/^\s*```[^\n]*\n/,'').replace(/\n```\s*$/,'').replace(/\r\n/g,'\n');
  const explanation=text.split(/^<<</m)[0].trim();
  const notes=[...text.matchAll(/^<<<NOTES\s*\n([\s\S]*?)^<<<END\s*$/gm)].map(m=>m[1].trim()).join('\n\n');
  for(const match of text.matchAll(/^<<<EDIT ([^\n]+?) (\d+) (\d+)\s*\n([\s\S]*?)^<<<END[ \t]*$/gm)) {
    const path=cleanPath(match[1]),base=source.get(path),start=Number(match[2]),end=Number(match[3]);
    if(base===undefined){rejected.push(`${path}: not part of this report`);continue;}
    const count=base.split(/\r?\n/).length;
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<1||end<start||end>count){rejected.push(`${path}: invalid line range`);continue;}
    const body=match[4].replace(/\n$/,'');
    const list=pending.get(path)||[];
    if(list.some(edit=>start<=edit.end&&end>=edit.start)){rejected.push(`${path}: overlapping line ranges`);pending.delete(path);source.delete(path);continue;}
    list.push({start,end,body});pending.set(path,list);
  }
  const base=new Map([...pending.keys()].flatMap(path=>source.has(path)?[[path,source.get(path)!] as [string,string]]:[]));
  let changes:Change[]=[];
  for(const [path,content] of base){
    const starts=[0];for(const match of content.matchAll(/\n/g))starts.push(match.index!+1);
    // From the end, so earlier offsets stay right.
    for(const change of pending.get(path)!.sort((a,b)=>b.start-a.start)){
      const start=starts[change.start-1],end=starts[change.end]??content.length;
      const original=content.slice(start,end),eol=content.includes('\r\n')?'\r\n':'\n';
      changes=addChange(base,changes,{path,start,end,text:change.body.replace(/\n/g,eol)+(original.endsWith('\n')?eol:''),why:explanation});
    }
  }
  const edits=toEdits(base,changes);
  if(text.includes('<<<EDIT')&&!edits.length&&!rejected.length)rejected.push('The model returned an incomplete edit.');
  return {explanation,notes,edits,rejected,changes};
}

export type ChromeAIState='missing'|'unavailable'|'downloadable'|'downloading'|'available';

export interface LanguageModelSession {
  prompt(input:string,options?:{signal?:AbortSignal}):Promise<string>;
  measureInputUsage?(input:string):Promise<number>;
  inputQuota?:number;
  destroy?():void;
}
interface LanguageModelApi {
  availability(options?:Record<string,unknown>):Promise<string>;
  create(options?:Record<string,unknown>):Promise<LanguageModelSession>;
}
const MODALITIES={expectedInputs:[{type:'text',languages:['en']}],expectedOutputs:[{type:'text',languages:['en']}]};
const api=():LanguageModelApi|undefined=>(globalThis as any).LanguageModel;

export const chromeAISupported=()=>Boolean(api());

export async function chromeAIState():Promise<ChromeAIState> {
  const model=api();
  if(!model)return 'missing';
  try {
    const state=await model.availability(MODALITIES);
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

// Long reports are cut down to the parts around the error until they fit.
async function fit(session:LanguageModelSession,build:(pack:Pack)=>string,pack:(limit:number)=>Pack):Promise<string> {
  const quota=session.inputQuota;
  for(let limit=48000;;limit=Math.floor(limit/2)) {
    const text=build(pack(limit));
    if(!quota||!session.measureInputUsage)return text;
    let usage=0;
    try{usage=await session.measureInputUsage(text);}catch{return text;}
    // Leave room for the reply.
    if(usage<=quota*0.7)return text;
    if(limit<1500)throw new Error('This request is too long for browser AI. Use Gemini instead.');
  }
}

export interface ChromeAIRequest extends RepairJob {
  onDownload?(fraction:number):void;
  prepared?:Promise<LanguageModelSession>;
  onReady?():void;
}

export function prepareChromeAI(signal?:AbortSignal,onDownload?:(fraction:number)=>void):Promise<LanguageModelSession>{
  const model=api();
  if(!model)return Promise.reject(new Error('This browser has no built-in AI model.'));
  return model.create({...MODALITIES,initialPrompts:[{role:'system',content:LINE_CONTRACT}],signal,
    monitor:onDownload?(monitor:any)=>monitor.addEventListener('downloadprogress',(event:any)=>onDownload(event.loaded??0)):undefined});
}
export async function chromeAIRepair({files,log,request,context,report,places,focus,signal,onDownload,prepared,onReady}:ChromeAIRequest):Promise<ContractResult> {
  const session=await (prepared||prepareChromeAI(signal,onDownload));
  try {
    signal?.throwIfAborted();onReady?.();
    // The tail of the log holds the errors; the banner at the top is noise.
    const tail=log.slice(-4000);
    const build=(pack:Pack)=>[
      request?.trim()?`Request: ${request.trim()}`:'Fix the LaTeX compilation errors below.',
      ...(report?[report.slice(0,5000)]:[]),
      ...(context?[context.slice(0,2000)]:[]),
      ...(pack.partial?[PARTIAL_NOTE]:[]),
      '',
      'Compiler log (end):',
      tail,
      '',
      'Report source:',
      describePack(pack,true),
    ].join('\n');
    const text=await fit(session,build,limit=>packSources(files,log,limit,focus,places));
    const reply=await session.prompt(text,{signal});
    const result=parseLineReply(reply,files);
    if(!result.edits.length&&result.rejected.length) {
      // One retry: a rejected block is usually retyped context, and saying so fixes it.
      const retry=await session.prompt(`Those edits were refused: ${result.rejected.join('; ')}. Use the original line numbers and the <<<EDIT path start end format. Reply again with only the minimal corrected block.`,{signal});
      const second=parseLineReply(retry,files);
      if(second.edits.length)return second;
      return {...second,rejected:[...result.rejected,...second.rejected]};
    }
    return result;
  } finally {session.destroy?.();}
}
