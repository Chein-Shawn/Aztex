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
    if(!match||!model.supportedGenerationMethods?.includes('generateContent'))return [];
    return [{id,inputTokens:Number(model.inputTokenLimit)||0,outputTokens:Number(model.outputTokenLimit)||0,version:Number(match[1]),lite:Boolean(match[2])}];
  }).sort((a,b)=>Number(a.lite)-Number(b.lite)||b.version-a.version).map(({id,inputTokens,outputTokens})=>({id,inputTokens,outputTokens}));
}
export async function listGeminiModels(key:string,signal?:AbortSignal):Promise<GeminiModel[]> {
  const data=await call('/models?pageSize=200',cleanGeminiKey(key),{signal});
  return chooseGeminiModels(Array.isArray(data?.models)?data.models:[]);
}

const pause=(ms:number,signal?:AbortSignal)=>new Promise<void>((resolve,reject)=>{
  if(signal?.aborted){reject(signal.reason);return;}
  const stop=()=>{clearTimeout(timer);reject(signal!.reason);};
  const timer=setTimeout(()=>{signal?.removeEventListener('abort',stop);resolve();},ms);
  signal?.addEventListener('abort',stop,{once:true});
});

export interface GeminiReply {text:string;model:string;inputTokens:number;outputTokens:number;}
// Each Flash model has its own free limit, so a used-up one is not the end.
export async function askGemini(prompt:string,{key=geminiKey(),models,signal,maxOutputTokens=16384}:{key?:string;models?:GeminiModel[];signal?:AbortSignal;maxOutputTokens?:number}={}):Promise<GeminiReply> {
  if(!key)throw fail('invalid-key');
  const available=models??await listGeminiModels(key,signal);
  if(!available.length)throw fail('denied');
  let last:GeminiError|undefined;
  for(const model of available.slice(0,4)){
    try{
      const data=await call(`/models/${encodeURIComponent(model.id)}:generateContent`,key,{signal,body:{contents:[{role:'user',parts:[{text:prompt}]}],generationConfig:{maxOutputTokens:model.outputTokens?Math.min(maxOutputTokens,model.outputTokens):maxOutputTokens}}});
      const candidate=data?.candidates?.[0],finish=candidate?.finishReason;
      if(data?.promptFeedback?.blockReason)throw fail('blocked');
      // A reply cut off half way must not be applied as if it were complete.
      if(finish==='MAX_TOKENS')throw fail('too-long');
      const text=(candidate?.content?.parts||[]).filter((part:any)=>!part.thought).map((part:any)=>part.text||'').join('');
      if(!text.trim())throw fail(finish&&finish!=='STOP'?'blocked':'unknown');
      return {text,model:model.id,inputTokens:Number(data?.usageMetadata?.promptTokenCount)||0,outputTokens:Number(data?.usageMetadata?.candidatesTokenCount)||0};
    }catch(error){
      if(!(error instanceof GeminiError)||!['quota','busy','unknown'].includes(error.problem))throw error;
      last=error;
    }
  }
  throw last!;
}

// Listing models only proves the key exists, so connecting asks a real question.
export async function connectGemini(value:string,{remember=true,signal,onWaiting,delays=[4000,8000,12000,16000,20000]}:{remember?:boolean;signal?:AbortSignal;onWaiting?():void;delays?:number[]}={}):Promise<GeminiReply> {
  const key=cleanGeminiKey(value);
  if(!plausibleGeminiKey(key))throw fail('invalid-key');
  for(let attempt=0;;attempt++){
    try{
      const reply=await askGemini('Reply with the single word OK.',{key,signal});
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
