// Gemini, called straight from this browser with the reader's own free key.
//
// The key belongs to the reader and stays on this device: it is sent only to
// Google, in a header, never in a URL, and never reaches a report, Git or the
// Aztex server. Aztex has no key of its own and pays for nothing.
import {parseContractReply,type ContractResult,type SourceFile} from '../aiEditContract';
import {packSources} from '../contextPack';
import {repairPrompt,type RepairFocus} from '../repairPrompt';

const API='https://generativelanguage.googleapis.com/v1beta';
const STORE='aztex-gemini-key',EVENT='aztex-gemini-change';
export const GEMINI_KEY_PAGE='https://aistudio.google.com/apikey';

export type GeminiProblem='invalid-key'|'not-active'|'verification'|'denied'|'quota'|'region'|'busy'|'blocked'|'too-long'|'network'|'unknown';
export class GeminiError extends Error {
  constructor(readonly problem:GeminiProblem,message:string){super(message);}
}
const MESSAGES:Record<GeminiProblem,string>={
  'invalid-key':'Google did not recognise this key. Copy the whole key and paste it again.',
  'not-active':'Google is still activating this new key. This can take a minute.',
  verification:'Google asks you to verify this account on your phone before using the free tier. Open Google AI Studio to finish.',
  denied:'This Google account cannot use Gemini. School and work accounts are often restricted; try a personal account.',
  quota:'The free Gemini limit was reached. Wait a moment, or try again tomorrow.',
  region:'Gemini is not available from your current location.',
  busy:'Gemini is busy. Try again in a moment.',
  blocked:'Gemini declined to answer this request.',
  'too-long':'The answer was too long to finish. Ask about a smaller part.',
  network:'Could not reach Google. Check your connection and try again.',
  unknown:'Gemini could not complete this request.',
};
const fail=(problem:GeminiProblem)=>new GeminiError(problem,MESSAGES[problem]);

// Pasting often brings along quotes, spaces or a line break.
export const cleanGeminiKey=(value:string)=>value.replace(/[\s"'`]/g,'');
// Google has changed the key format before, so only rule out what cannot be one.
export const plausibleGeminiKey=(value:string)=>/^[\w.-]{20,512}$/.test(cleanGeminiKey(value));

export function geminiKey():string {
  try{return sessionStorage.getItem(STORE)||localStorage.getItem(STORE)||'';}catch{return '';}
}
export function saveGeminiKey(key:string,remember:boolean) {
  forgetGeminiKey(false);
  (remember?localStorage:sessionStorage).setItem(STORE,cleanGeminiKey(key));
  window.dispatchEvent(new Event(EVENT));
}
export function forgetGeminiKey(announce=true) {
  sessionStorage.removeItem(STORE);localStorage.removeItem(STORE);
  if(announce)window.dispatchEvent(new Event(EVENT));
}
export function subscribeGemini(listener:()=>void) {
  // The storage event covers the same reader's other tabs.
  const other=(event:StorageEvent)=>{if(event.key===STORE)listener();};
  window.addEventListener(EVENT,listener);window.addEventListener('storage',other);
  return()=>{window.removeEventListener(EVENT,listener);window.removeEventListener('storage',other);};
}

export function classifyGeminiError(status:number,body:any):GeminiProblem {
  const text=JSON.stringify(body?.error??'');
  if(/FREE_TIER_VERIFICATION_REQUIRED/.test(text))return 'verification';
  if(/API_KEY_INVALID|reported as leaked/i.test(text))return 'invalid-key';
  if(/location is not supported/i.test(text))return 'region';
  if(status===401)return 'not-active';
  if(status===403)return 'denied';
  if(status===429||status===402)return 'quota';
  if(status===408||status>=500)return 'busy';
  return 'unknown';
}

async function call(path:string,key:string,init:{body?:unknown;signal?:AbortSignal}={}):Promise<any> {
  let response:Response;
  try{
    response=await fetch(`${API}${path}`,{method:init.body===undefined?'GET':'POST',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal:init.signal,
      headers:{'x-goog-api-key':key,...(init.body===undefined?{}:{'Content-Type':'application/json'})},
      body:init.body===undefined?undefined:JSON.stringify(init.body)});
  }catch(error){if(init.signal?.aborted)throw error;throw fail('network');}
  let data:any;try{data=await response.json();}catch{throw fail(response.ok?'unknown':classifyGeminiError(response.status,undefined));}
  if(!response.ok)throw fail(classifyGeminiError(response.status,data));
  return data;
}

export interface GeminiModel {id:string;inputTokens:number;outputTokens:number;}
// Stable Flash models are the ones with a free tier. Names change every few
// months, so choose from what this key can see instead of hard-coding one.
export function chooseGeminiModels(models:any[]):GeminiModel[] {
  return models.flatMap(model=>{
    const id=String(model?.name||'').replace(/^models\//,''),match=id.match(/^gemini-(\d+(?:\.\d+)?)-flash(-lite)?$/);
    // Older ones are being retired and take different settings.
    if(!match||Number(match[1])<3||!model.supportedGenerationMethods?.includes('generateContent'))return [];
    return [{id,inputTokens:Number(model.inputTokenLimit)||0,outputTokens:Number(model.outputTokenLimit)||0,version:Number(match[1]),lite:Boolean(match[2])}];
  }).sort((a,b)=>Number(a.lite)-Number(b.lite)||b.version-a.version).map(({id,inputTokens,outputTokens})=>({id,inputTokens,outputTokens}));
}
const light=(model:GeminiModel)=>model.id.endsWith('-lite');
// Best model first, then a light one: when Google is busy the large models are
// usually busy together, while a light one still answers.
export function askingOrder(models:GeminiModel[]):GeminiModel[] {
  const full=models.filter(model=>!light(model)),lite=models.filter(light);
  return Array.from({length:Math.max(full.length,lite.length)},(_,index)=>[full[index],lite[index]]).flat().filter(Boolean).slice(0,6);
}
// Google sometimes accepts a request and then stays silent, so nothing waits for
// it without an end.
const LIST_WAIT=12000;
async function within<T>(ms:number,signal:AbortSignal|undefined,work:(signal:AbortSignal)=>Promise<T>):Promise<T> {
  signal?.throwIfAborted();
  const control=new AbortController(),stop=()=>control.abort(signal!.reason);let late=false;
  const timer=setTimeout(()=>{late=true;control.abort();},ms);signal?.addEventListener('abort',stop,{once:true});
  try{return await work(control.signal);}catch(error){throw late?fail('busy'):error;}finally{clearTimeout(timer);signal?.removeEventListener('abort',stop);}
}
let known:{key:string;at:number;models:GeminiModel[]}|undefined;
export async function listGeminiModels(key:string,signal?:AbortSignal):Promise<GeminiModel[]> {
  const clean=cleanGeminiKey(key);
  if(known?.key===clean&&Date.now()-known.at<600000)return known.models;
  const data=await within(LIST_WAIT,signal,inner=>call('/models?pageSize=200',clean,{signal:inner})),models=chooseGeminiModels(Array.isArray(data?.models)?data.models:[]);
  if(models.length)known={key:clean,at:Date.now(),models};
  return models;
}

const pause=(ms:number,signal?:AbortSignal)=>new Promise<void>((resolve,reject)=>{
  if(signal?.aborted){reject(signal.reason);return;}
  const stop=()=>{clearTimeout(timer);reject(signal!.reason);};
  const timer=setTimeout(()=>{signal?.removeEventListener('abort',stop);resolve();},ms);
  signal?.addEventListener('abort',stop,{once:true});
});

export interface GeminiReply {text:string;model:string;inputTokens:number;outputTokens:number;}
export interface GeminiAttachment {mimeType:string;data:string;}
async function askModel(model:GeminiModel,prompt:string,key:string,maxOutputTokens:number,signal:AbortSignal,attachment?:GeminiAttachment):Promise<GeminiReply> {
  const limit=model.outputTokens?Math.min(maxOutputTokens,model.outputTokens):maxOutputTokens;
  const send=(quick:boolean)=>call(`/models/${encodeURIComponent(model.id)}:generateContent`,key,{signal,body:{contents:[{role:'user',parts:[...(attachment?[{inlineData:attachment}]:[]),{text:prompt}]}],
    // Repairs are small and checked by compiling, so long deliberation only adds waiting.
    generationConfig:{maxOutputTokens:limit,...(quick?{thinkingConfig:{thinkingLevel:'LOW'}}:{})}}});
  let data:any;
  try{data=await send(!light(model));}
  // A model that does not know this setting still answers without it.
  catch(error){if(!(error instanceof GeminiError)||error.problem!=='unknown')throw error;data=await send(false);}
  const candidate=data?.candidates?.[0],finish=candidate?.finishReason;
  if(data?.promptFeedback?.blockReason)throw fail('blocked');
  // A reply cut off half way must not be applied as if it were complete.
  if(finish==='MAX_TOKENS')throw fail('too-long');
  const text=(candidate?.content?.parts||[]).filter((part:any)=>!part.thought).map((part:any)=>part.text||'').join('');
  if(!text.trim())throw fail(finish&&finish!=='STOP'?'blocked':'unknown');
  return {text,model:model.id,inputTokens:Number(data?.usageMetadata?.promptTokenCount)||0,outputTokens:Number(data?.usageMetadata?.candidatesTokenCount)||0};
}
// The longest a reader waits for one repair, however many requests it takes.
const REPAIR_WAIT=90000;
export interface AskOptions {key?:string;models?:GeminiModel[];signal?:AbortSignal;maxOutputTokens?:number;patience?:number;giveUp?:number;retryDelays?:number[];attachment?:GeminiAttachment;onSwitch?(model:string):void;}
// Free models are often busy or slow, and each has its own limit. Ask the best
// one first; when it fails, or is quiet for a while, ask the next one as well and
// take whichever answers first. When all of them were busy, wait and go round again.
export async function askGemini(prompt:string,{key=geminiKey(),models,signal,maxOutputTokens=16384,patience=6000,giveUp=REPAIR_WAIT,retryDelays=[4000,10000],attachment,onSwitch}:AskOptions={}):Promise<GeminiReply> {
  if(!key)throw fail('invalid-key');
  let queue=models??askingOrder(await listGeminiModels(key,signal));
  if(!queue.length)throw fail('denied');
  signal?.throwIfAborted();
  const control=new AbortController();
  return new Promise<GeminiReply>((resolve,reject)=>{
    let running=0,round=0,done=false,last:unknown,busy:GeminiModel[]=[],timer:ReturnType<typeof setTimeout>|undefined;
    const stop=()=>finish(()=>reject(signal!.reason)),limit=setTimeout(()=>finish(()=>reject(fail('busy'))),giveUp);
    function finish(settle:()=>void){if(done)return;done=true;clearTimeout(timer);clearTimeout(limit);signal?.removeEventListener('abort',stop);settle();control.abort();}
    function start(){
      clearTimeout(timer);if(done||!queue.length)return;
      const [model,...rest]=queue;queue=rest;running++;
      if(last||round||running>1)onSwitch?.(model.id);
      if(queue.length)timer=setTimeout(start,patience);
      askModel(model,prompt,key,maxOutputTokens,control.signal,attachment).then(reply=>finish(()=>resolve(reply)),error=>{
        running--;if(done)return;
        // Another model cannot help with a refused key or a reply that is too long.
        if(!(error instanceof GeminiError)||!['quota','busy','unknown'].includes(error.problem)){finish(()=>reject(error));return;}
        // Only a busy model is worth asking again; a used-up limit stays used up.
        if(error.problem==='busy')busy.push(model);
        last=error;
        if(queue.length){start();return;}
        if(running)return;
        if(busy.length&&round<retryDelays.length){queue=busy;busy=[];timer=setTimeout(start,retryDelays[round++]);return;}
        finish(()=>reject(last));
      });
    }
    signal?.addEventListener('abort',stop,{once:true});start();
  });
}

// Listing models only proves the key exists, so connecting asks a real question.
export async function connectGemini(value:string,{remember=true,signal,onWaiting,delays=Array(18).fill(5000)}:{remember?:boolean;signal?:AbortSignal;onWaiting?():void;delays?:number[]}={}):Promise<GeminiReply> {
  const key=cleanGeminiKey(value);
  if(!plausibleGeminiKey(key))throw fail('invalid-key');
  for(let attempt=0;;attempt++){
    try{
      // The lightest model answers soonest, and any answer proves the key works.
      const reply=await askGemini('Reply with the single word OK.',{key,signal,models:[...await listGeminiModels(key,signal)].reverse(),patience:4000,giveUp:45000,maxOutputTokens:1024});
      signal?.throwIfAborted();
      saveGeminiKey(key,remember);return reply;
    }catch(error){
      if(!(error instanceof GeminiError)||error.problem!=='not-active'||attempt>=delays.length)throw error;
      onWaiting?.();await pause(delays[attempt],signal);
    }
  }
}

// Gemini can read far more, but a shorter request is answered sooner and stays
// clear of the free per-minute limit.
const PROMPT_LIMIT=90000;
export interface GeminiRepair {files:SourceFile[];log:string;request?:string;context?:string;focus?:RepairFocus;attachment?:GeminiAttachment;signal?:AbortSignal;onSwitch?(model:string):void;}
export async function geminiRepair({files,log,request,context,focus,attachment,signal,onSwitch}:GeminiRepair):Promise<ContractResult&{model:string;inputTokens:number;outputTokens:number;partial:boolean}> {
  const pack=packSources(files,log,PROMPT_LIMIT,focus),prompt=repairPrompt({pack,log,request,context,withPdf:Boolean(attachment)});
  const started=Date.now();
  let reply=await askGemini(prompt,{signal,attachment,onSwitch}),result=parseContractReply(reply.text,files);
  const left=REPAIR_WAIT-(Date.now()-started);
  if(!result.edits.length&&result.rejected.length&&left>5000) {
    // Usually the source was retyped instead of copied; saying so once fixes it.
    reply=await askGemini(`${prompt}\n\nYour previous answer was refused: ${result.rejected.join('; ')}. Copy the FIND lines character for character from the source above, with enough lines to be unique.`,{signal,attachment,onSwitch,giveUp:left});
    const second=parseContractReply(reply.text,files);
    result=second.edits.length?second:{...second,rejected:[...result.rejected,...second.rejected]};
  }
  return {...result,model:reply.model,inputTokens:reply.inputTokens,outputTokens:reply.outputTokens,partial:pack.partial};
}
