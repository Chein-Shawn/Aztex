// The Aztex side of the browser extension bridge.
//
// A web page cannot read another origin's logged-in chat session: same-origin
// policy, no CORS, no cooperating postMessage. An extension can, because the
// reader installed it and granted it those sites. So Aztex asks the extension,
// the extension drives the chat tab the reader is already signed in to, and the
// reply comes back through the same channel.
import {EDIT_CONTRACT,describeSources,parseContractReply,type ContractResult,type SourceFile} from './aiEditContract';

export const EXTENSION_PROVIDERS:Record<string,string>={deepseek:'DeepSeek',gemini:'Gemini',chatgpt:'ChatGPT',claude:'Claude'};
const CHANNEL='aztex-ai',TAG='aztex-ai-extension';

interface Pending {id:string;resolve(value:any):void;reject(error:Error):void;}

function ask(type:string,payload:unknown,timeout:number):Promise<any> {
  return new Promise((resolve,reject)=>{
    const id=`${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const pending:Pending={id,resolve,reject};
    const timer=setTimeout(()=>{done();reject(new Error('The Aztex extension did not answer.'));},timeout);
    function listener(event:MessageEvent) {
      if(event.source!==window)return;
      const data=event.data;
      if(!data||data.channel!==TAG||data.id!==pending.id)return;
      done();
      if(data.reply?.error)reject(new Error(data.reply.error));
      else resolve(data.reply);
    }
    function done(){clearTimeout(timer);window.removeEventListener('message',listener);}
    window.addEventListener('message',listener);
    window.postMessage({channel:CHANNEL,id,type,payload},window.location.origin);
  });
}

export async function extensionPresent(timeout=1200):Promise<boolean> {
  try{return Boolean((await ask('ping',undefined,timeout))?.ready);}catch{return false;}
}

export function buildChatPrompt(files:SourceFile[],log:string,request?:string,withPdf=false,context=''):string {
  return [
    EDIT_CONTRACT,
    '',
    ...(context?[context,'']:[]),
    ...(withPdf?['The attached PDF is what this source currently produces. Use it to see the layout; the edits still go in the source.','']:[]),
    request?.trim()?`Request: ${request.trim()}`:'Fix the LaTeX compilation errors below.',
    '',
    'Compiler log (end):',
    log.slice(-6000),
    '',
    'Report source:',
    describeSources(files),
  ].join('\n');
}

export interface AttachedPdf {name:string;base64:string;}

export async function extensionRepair(
  provider:string,
  files:SourceFile[],
  log:string,
  request?:string,
  pdf?:AttachedPdf,
  context='',
):Promise<ContractResult> {
  if(!EXTENSION_PROVIDERS[provider])throw new Error(`Unknown AI provider: ${provider}`);
  const answer=await ask('repair',{provider,prompt:buildChatPrompt(files,log,request,Boolean(pdf),context),pdf},300000);
  const reply=typeof answer?.reply==='string'?answer.reply:'';
  if(!reply.trim())throw new Error('The chat returned nothing readable.');
  const result=parseContractReply(reply,files);
  if(!result.edits.length&&result.rejected.length) {
    // The chat reworded the source instead of copying it. Say so and ask once more.
    const retry=await ask('repair',{provider,prompt:`${buildChatPrompt(files,log,request,Boolean(pdf),context)}\n\nYour previous answer was refused: ${result.rejected.join('; ')}. Copy the FIND lines character for character from the source above.`},300000);
    const second=parseContractReply(typeof retry?.reply==='string'?retry.reply:'',files);
    if(second.edits.length)return second;
    return {...second,rejected:[...result.rejected,...second.rejected]};
  }
  return result;
}
