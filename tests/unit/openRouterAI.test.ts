import {webcrypto} from 'node:crypto';
import {createOpenRouterAuthorization,exchangeOpenRouterCode,openRouterAccount,disconnectOpenRouter,openRouterRepair,connectOpenRouter} from '../../src/components/lab/openRouterAI';
const key='test-key-never-a-real-credential-12345';
const file={path:'main.tex',content:'Original'};
const response=(data:unknown,status=200)=>({ok:status<400,status,text:async()=>JSON.stringify(data)} as Response);
beforeAll(()=>{
 Object.assign(crypto,{getRandomValues:(a:Uint8Array)=>webcrypto.getRandomValues(a),subtle:webcrypto.subtle});
 if(!AbortSignal.timeout)Object.defineProperty(AbortSignal,'timeout',{value:()=>new AbortController().signal,configurable:true});
 if(!AbortSignal.any)Object.defineProperty(AbortSignal,'any',{value:(signals:AbortSignal[])=>signals[0],configurable:true});
});
afterEach(()=>{sessionStorage.clear();localStorage.clear();jest.restoreAllMocks();});
test('uses fresh PKCE and state with an HTTPS same-site callback, short-lived capped authorization',async()=>{
 const a=await createOpenRouterAuthorization('https://www.vocaldive.com','/AzTex');const b=await createOpenRouterAuthorization('https://www.vocaldive.com','/AzTex');
 const url=new URL(a.url);expect(url.origin).toBe('https://openrouter.ai');expect(url.searchParams.get('callback_url')).toBe('https://www.vocaldive.com/AzTex/ai-connect.html');
 expect(a.verifier).not.toBe(b.verifier);expect(a.state).not.toBe(b.state);expect(url.searchParams.get('code_challenge')).not.toBe(a.verifier);
 expect(url.searchParams.get('code_challenge_method')).toBe('S256');expect(url.searchParams.get('expiration')).toBe('1-day');expect(url.searchParams.get('limit')).toBe('0.01');
 await expect(createOpenRouterAuthorization('http://unsafe.test','/AzTex')).rejects.toThrow(/HTTPS/);
});
test('keeps the connection in this tab only, expires it and disconnects without uploading it',async()=>{
 global.fetch=jest.fn(async()=>response({key}));await exchangeOpenRouterCode('one-use-code','v'.repeat(43));
 expect(openRouterAccount()?.key).toBe(key);expect(localStorage.length).toBe(0);
 const [url,options]=(fetch as jest.Mock).mock.calls[0];expect(url).toBe('https://openrouter.ai/api/v1/auth/keys');expect(options.credentials).toBe('omit');expect(options.cache).toBe('no-store');
 expect(JSON.parse(options.body)).toEqual({code:'one-use-code',code_verifier:'v'.repeat(43),code_challenge_method:'S256'});
 sessionStorage.setItem('aztex-openrouter-session',JSON.stringify({key,created:Date.now()-9*3600000}));expect(openRouterAccount()).toBeUndefined();
 disconnectOpenRouter();expect(sessionStorage.length).toBe(0);
});
test('cancellation after code exchange cannot save a late credential',async()=>{
 const control=new AbortController();global.fetch=jest.fn(async()=>{control.abort();return response({key});});
 await expect(exchangeOpenRouterCode('one-use-code','v'.repeat(43),control.signal)).rejects.toThrow();expect(openRouterAccount()).toBeUndefined();
});
test('only asks the free router, never sends keys in URLs, and returns reviewable source edits',async()=>{
 sessionStorage.setItem('aztex-openrouter-session',JSON.stringify({key,created:Date.now()}));
 global.fetch=jest.fn(async()=>response({choices:[{message:{content:'Fixed.\n<<<FILE main.tex\n<<<FIND\nOriginal\n<<<REPLACE\nCorrected\n<<<END'}}]}));
 const result=await openRouterRepair({files:[file],log:'error'});expect(result.edits).toEqual([{path:'main.tex',base:'Original',content:'Corrected'}]);
 const [url,options]=(fetch as jest.Mock).mock.calls[0];expect(url).toBe('https://openrouter.ai/api/v1/chat/completions');expect(options.headers.Authorization).toBe(`Bearer ${key}`);
 const body=JSON.parse(options.body);expect(body.model).toBe('openrouter/free');expect(body.plugins).toBeUndefined();expect(body.models).toBeUndefined();expect(body.messages[0].content).not.toContain(key);
});
test('shows personal quota errors and never retries a paid model',async()=>{
 sessionStorage.setItem('aztex-openrouter-session',JSON.stringify({key,created:Date.now()}));
 global.fetch=jest.fn(async()=>response({error:{message:key}},429));
 await expect(openRouterRepair({files:[file],log:''})).rejects.toThrow(/daily limit/);expect(fetch).toHaveBeenCalledTimes(1);
 global.fetch=jest.fn(async()=>response({},402));await expect(openRouterRepair({files:[file],log:''})).rejects.toThrow(/not switch to a paid model/);
});
test('rejects blocked popups and canceled authorization without exchanging any code',async()=>{
 jest.spyOn(window,'open').mockReturnValue(null);await expect(connectOpenRouter()).rejects.toThrow(/popup/);
 const close=jest.fn();jest.spyOn(window,'open').mockReturnValue({close,location:{replace:jest.fn()}} as any);
 const control=new AbortController();const auth=connectOpenRouter(control.signal);control.abort();await expect(auth).rejects.toThrow(/canceled/);expect(close).toHaveBeenCalled();
});
test('ignores forged callback origin/source/state, exchanges a matching code just once',async()=>{
 const popup={close:jest.fn(),location:{replace:jest.fn()}};jest.spyOn(window,'open').mockReturnValue(popup as any);
 global.fetch=jest.fn(async()=>response({key}));const auth=connectOpenRouter();
 for(let i=0;i<10&&!popup.location.replace.mock.calls.length;i++)await new Promise(resolve=>setTimeout(resolve,0));
 const url=new URL(popup.location.replace.mock.calls[0][0]);const data={type:'aztex-openrouter-code',code:'good-code',state:url.searchParams.get('state')};
 const dispatch=(origin:string,source:any,value:any)=>window.dispatchEvent(new MessageEvent('message',{origin,source,data:value}));
 dispatch('https://evil.test',popup,data);dispatch(location.origin,window,data);dispatch(location.origin,popup,{...data,state:'wrong'});expect(fetch).not.toHaveBeenCalled();
 dispatch(location.origin,popup,data);dispatch(location.origin,popup,data);await auth;expect(fetch).toHaveBeenCalledTimes(1);expect(popup.close).toHaveBeenCalled();
});
