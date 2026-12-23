// Gemini, called straight from this browser with the reader's own free key.
//
// The key belongs to the reader and stays on this device: it is sent only to
// Google, in a header, never in a URL, and never reaches a report, Git or the
// Aztex server. Aztex has no key of its own and pays for nothing.
import {EDIT_CONTRACT,describeSources,parseContractReply,type ContractResult,type SourceFile} from '../aiEditContract';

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
let known:{key:string;at:number;models:GeminiModel[]}|undefined;
export async function listGeminiModels(key:string,signal?:AbortSignal):Promise<GeminiModel[]> {
  const clean=cleanGeminiKey(key);
  if(known?.key===clean&&Date.now()-known.at<600000)return known.models;
  const data=await call('/models?pageSize=200',clean,{signal}),models=chooseGeminiModels(Array.isArray(data?.models)?data.models:[]);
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
async function askModel(model:GeminiModel,prompt:string,key:string,maxOutputTokens:number,signal:AbortSignal):Promise<GeminiReply> {
  const limit=model.outputTokens?Math.min(maxOutputTokens,model.outputTokens):maxOutputTokens;
  const send=(quick:boolean)=>call(`/models/${encodeURIComponent(model.id)}:generateContent`,key,{signal,body:{contents:[{role:'user',parts:[{text:prompt}]}],
    // Repairs are small and checked by compiling, so long deliberation only adds waiting.
    generationConfig:{maxOutputTokens:limit,...(quick?{thinkingConfig:{thinkingLevel:'LOW'}}:{})}}});
  let data:any;
  try{data=await send(!model.id.endsWith('-lite'));}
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
// Free models are often busy or slow, and each has its own limit. Ask the best
// one first; when it fails, or is quiet for a while, ask the next one as well and
// take whichever answers first.
export async function askGemini(prompt:string,{key=geminiKey(),models,signal,maxOutputTokens=16384,patience=8000,giveUp=90000}:{key?:string;models?:GeminiModel[];signal?:AbortSignal;maxOutputTokens?:number;patience?:number;giveUp?:number}={}):Promise<GeminiReply> {
  if(!key)throw fail('invalid-key');
  const available=(models??await listGeminiModels(key,signal)).slice(0,4);
  if(!available.length)throw fail('denied');
  signal?.throwIfAborted();
  const control=new AbortController();
  return new Promise<GeminiReply>((resolve,reject)=>{
    let next=0,running=0,done=false,last:unknown,timer:ReturnType<typeof setTimeout>|undefined;
    const stop=()=>finish(()=>reject(signal!.reason)),limit=setTimeout(()=>finish(()=>reject(fail('busy'))),giveUp);
    function finish(settle:()=>void){if(done)return;done=true;clearTimeout(timer);clearTimeout(limit);signal?.removeEventListener('abort',stop);settle();control.abort();}
    function start(){
      clearTimeout(timer);if(done||next>=available.length)return;
      const model=available[next++];running++;
      if(next<available.length)timer=setTimeout(start,patience);
      askModel(model,prompt,key,maxOutputTokens,control.signal).then(reply=>finish(()=>resolve(reply)),error=>{
        running--;if(done)return;
        // Another model cannot help with a refused key or a reply that is too long.
        if(!(error instanceof GeminiError)||!['quota','busy','unknown'].includes(error.problem)){finish(()=>reject(error));return;}
        last=error;if(next<available.length)start();else if(!running)finish(()=>reject(last));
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
      const reply=await askGemini('Reply with the single word OK.',{key,signal,models:[...await listGeminiModels(key,signal)].reverse(),patience:4000,giveUp:30000,maxOutputTokens:1024});
      signal?.throwIfAborted();
      saveGeminiKey(key,remember);return reply;
    }catch(error){
      if(!(error instanceof GeminiError)||error.problem!=='not-active'||attempt>=delays.length)throw error;
      onWaiting?.();await pause(delays[attempt],signal);
    }
  }
}

export async function geminiRepair({files,log,request,context,signal}:{files:SourceFile[];log:string;request?:string;context?:string;signal?:AbortSignal}):Promise<ContractResult&{model:string;inputTokens:number;outputTokens:number}> {
  const prompt=[EDIT_CONTRACT,'',...(context?[context,'']:[]),request?.trim()?`Request: ${request.trim()}`:'Fix the LaTeX compilation errors below.','','Compiler log (end):',log.slice(-6000),'','Report source:',describeSources(files)].join('\n');
  const reply=await askGemini(prompt,{signal});
  return {...parseContractReply(reply.text,files),model:reply.model,inputTokens:reply.inputTokens,outputTokens:reply.outputTokens};
}
