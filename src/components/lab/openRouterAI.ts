import {packSources} from './contextPack';
import {repairPrompt,type RepairFocus} from './repairPrompt';
import {parseContractReply,type SourceFile,type ContractResult} from './aiEditContract';

const SESSION='aztex-openrouter-session',EVENT='aztex-openrouter-change';
const API='https://openrouter.ai/api/v1';
const TTL=8*3600000;
export interface FreeAIAccount {key:string;created:number;}
export function openRouterAccount():FreeAIAccount|undefined {
  try{const data=JSON.parse(sessionStorage.getItem(SESSION)||'null');if(data&&typeof data.key==='string'&&data.key.length>=20&&data.key.length<=256&&Date.now()-data.created<TTL&&data.created<=Date.now())return data;}catch{}return undefined;
}
export function disconnectOpenRouter(){sessionStorage.removeItem(SESSION);window.dispatchEvent(new Event(EVENT));}
export function subscribeOpenRouter(listener:()=>void){window.addEventListener(EVENT,listener);return()=>window.removeEventListener(EVENT,listener);}
const encode=(bytes:Uint8Array)=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
export async function createOpenRouterAuthorization(origin:string,base:string){
  const verifier=encode(crypto.getRandomValues(new Uint8Array(32))),state=encode(crypto.getRandomValues(new Uint8Array(32)));
  const challenge=encode(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))));
  const callback=new URL(`${base}/ai-connect.html`,origin);
  if(callback.protocol!=='https:'&&!['localhost','127.0.0.1','[::1]'].includes(callback.hostname))throw new Error('AI sign-in requires HTTPS.');
  const url=new URL('https://openrouter.ai/auth');
  url.search=new URLSearchParams({callback_url:callback.href,code_challenge:challenge,code_challenge_method:'S256',state,key_label:'Aztex · free models',limit:'0.01',expiration:'1-day'}).toString();
  return {url:url.href,verifier,state};
}
async function jsonResponse(response:Response,max=2_000_000){
  const text=await response.text();if(text.length>max)throw new Error('The AI response was too large.');
  let value:any;try{value=JSON.parse(text);}catch{throw new Error('The AI service returned an unreadable response.');}
  if(!response.ok){if(response.status===429)throw new Error('The free AI service is busy or your daily limit was reached. Try again later or use browser AI.');if(response.status===401||response.status===403)throw new Error('AI access expired or was declined. Connect again.');if(response.status===402)throw new Error('This account cannot use the free AI request right now. Aztex will not switch to a paid model.');throw new Error('The AI service could not complete this request.');}
  return value;
}
export async function exchangeOpenRouterCode(code:string,verifier:string,signal?:AbortSignal){
  if(!code||code.length>4096||!/^[A-Za-z0-9_-]{43,128}$/.test(verifier))throw new Error('Invalid AI sign-in response.');
  const result=await jsonResponse(await fetch(`${API}/auth/keys`,{method:'POST',cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({code,code_verifier:verifier,code_challenge_method:'S256'})}),10000);
  if(typeof result.key!=='string'||result.key.length<20||result.key.length>256||/\s/.test(result.key))throw new Error('AI sign-in did not return a valid connection.');
  signal?.throwIfAborted();
  const account={key:result.key,created:Date.now()};sessionStorage.setItem(SESSION,JSON.stringify(account));window.dispatchEvent(new Event(EVENT));return account;
}
// The report stays open. Only the short-lived authorization code crosses back
// from the provider popup; neither the report nor an API key goes in a URL.
export function connectOpenRouter(signal?:AbortSignal):Promise<FreeAIAccount>{
  const popup=window.open('about:blank','aztex-openrouter-login','popup,width=560,height=720');
  if(!popup)return Promise.reject(new Error('Allow the sign-in popup, then try again.'));
  return new Promise((resolve,reject)=>{
    let state='',verifier='',used=false,settled=false;
    const channel=typeof BroadcastChannel!=='undefined'?new BroadcastChannel('aztex-ai-auth'):undefined;
    function cleanup(){clearTimeout(timeout);window.removeEventListener('message',message);signal?.removeEventListener('abort',cancel);channel?.close();}
    function fail(error:Error){if(settled)return;settled=true;cleanup();popup?.close();reject(error);}
    function cancel(){fail(new DOMException('AI sign-in canceled.','AbortError'));}
    async function receive(data:any){
      if(settled||used||!state||data?.type!=='aztex-openrouter-code'||data.state!==state)return;
      if(data.error){fail(new Error('AI sign-in was canceled.'));return;}
      if(typeof data.code!=='string'||!data.code||data.code.length>4096)return;
      used=true;
      try{const account=await exchangeOpenRouterCode(data.code,verifier,signal);if(settled)return;settled=true;cleanup();popup?.close();resolve(account);}catch(error){fail(error as Error);}
    }
    function message(event:MessageEvent){if(event.origin!==location.origin||event.source!==popup)return;void receive(event.data);}
    if(channel)channel.onmessage=event=>{void receive(event.data);};
    const timeout=setTimeout(()=>fail(new Error('AI sign-in timed out. Your report is still open; try again.')),10*60*1000);
    window.addEventListener('message',message);signal?.addEventListener('abort',cancel,{once:true});
    if(signal?.aborted){cancel();return;}
    void createOpenRouterAuthorization(location.origin,__BASE_PATH__).then(auth=>{if(settled)return;state=auth.state;verifier=auth.verifier;popup.location.replace(auth.url);}).catch(error=>fail(error));
  });
}

export async function openRouterRepair({files,log,request,context,focus,signal}:{files:SourceFile[];log:string;request?:string;context?:string;focus?:RepairFocus;signal?:AbortSignal}):Promise<ContractResult>{
  const account=openRouterAccount();if(!account)throw new Error('Connect free cloud AI first.');
  const prompt=repairPrompt({pack:packSources(files,log,60000,focus),log,request,context});
  const boundedSignal=signal?AbortSignal.any([signal,AbortSignal.timeout(120000)]):AbortSignal.timeout(120000);
  if(prompt.length>160000)throw new Error('Select a smaller section before asking AI to edit this report.');
  // This fixed router only selects free models. Never add paid fallbacks,
  // plugins, web search or automatic credit purchases to this request.
  const response=await jsonResponse(await fetch(`${API}/chat/completions`,{method:'POST',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal:boundedSignal,headers:{Authorization:`Bearer ${account.key}`,'Content-Type':'application/json','X-OpenRouter-Title':'Aztex'},body:JSON.stringify({model:'openrouter/free',messages:[{role:'user',content:prompt}],max_tokens:4096,stream:false})}));
  const text=response.choices?.[0]?.message?.content;
  if(typeof text!=='string'||!text.trim())throw new Error('The AI service returned no suggested changes. Try again.');
  return parseContractReply(text,files);
}
