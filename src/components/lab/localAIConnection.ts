const KEY='aztex-local-ai-pair',EVENT='aztex-local-ai-change',CHANNEL='aztex-local-ai-pair';
export const AI_ENDPOINT='http://127.0.0.1:9547';
let ready=false;
export function localAIToken(){try{const saved=JSON.parse(sessionStorage.getItem(KEY)||'null');return saved&&Date.now()-saved.created<8*3600000&&/^[\w-]{20,128}$/.test(saved.token)?saved.token:'';}catch{return '';}}
export const localAIReady=()=>ready;
export function setLocalAIReady(value:boolean){ready=value;window.dispatchEvent(new Event(EVENT));}
export function rememberLocalAI(token:string){if(!/^[\w-]{20,128}$/.test(token))return;sessionStorage.setItem(KEY,JSON.stringify({token,created:Date.now()}));setLocalAIReady(false);}
export function forgetLocalAI(){sessionStorage.removeItem(KEY);setLocalAIReady(false);if(typeof BroadcastChannel!=='undefined'){const channel=new BroadcastChannel(CHANNEL);channel.postMessage({disconnect:true});channel.close();}}
export function consumeLocalAIPair(){
  if(!location.hash.startsWith('#aztex-ai='))return false;
  const params=new URLSearchParams(location.hash.slice(1)),token=params.get('aztex-ai')||'',project=params.get('project');
  history.replaceState(null,'',location.pathname+location.search+(project&&/^[a-f0-9-]{36}$/.test(project)?`#yjs:${project}`:''));
  if(!/^[\w-]{43}$/.test(token))return false;rememberLocalAI(token);
  if(typeof BroadcastChannel!=='undefined'){const channel=new BroadcastChannel(CHANNEL);channel.postMessage({token});channel.close();}
  return true;
}
export function subscribeLocalAI(listener:()=>void){
  const channel=typeof BroadcastChannel!=='undefined'?new BroadcastChannel(CHANNEL):undefined;
  if(channel)channel.onmessage=event=>{if(event.data?.disconnect){sessionStorage.removeItem(KEY);setLocalAIReady(false);}else if(typeof event.data?.token==='string')rememberLocalAI(event.data.token);};
  window.addEventListener(EVENT,listener);return()=>{channel?.close();window.removeEventListener(EVENT,listener);};
}
export async function localAIRequest(path:string,token=localAIToken(),body?:unknown,signal?:AbortSignal){
  const response=await fetch(`${AI_ENDPOINT}${path}`,{method:body===undefined?'GET':'POST',cache:'no-store',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(path==='/repair'?660000:35000)]):AbortSignal.timeout(path==='/repair'?660000:35000),headers:{Authorization:`Bearer ${token}`,...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});
  const value=await response.json();if(!response.ok)throw new Error(value.error||'Could not connect to the local Codex helper');return value;
}
export async function downloadMacAISetup(project?:string,provider='codex'){
  const response=await fetch(`${__BASE_PATH__}/downloads/aztex-mac-setup.zip`);if(!response.ok)throw new Error('Could not download the Mac setup package.');
  const {default:JSZip}=await import('jszip'),zip=await JSZip.loadAsync(await response.arrayBuffer());
  zip.file('provider.txt',['codex','claude','gemini'].includes(provider)?provider:'api');
  zip.file('return-url.txt',`https://www.vocaldive.com/AzTex/${project&&/^[a-f0-9-]{36}$/.test(project)?`#yjs:${project}`:''}`);
  const blob=await zip.generateAsync({type:'blob',platform:'UNIX'}),url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download='Aztex-Mac-Setup.zip';link.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
