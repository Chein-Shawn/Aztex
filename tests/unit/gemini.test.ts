import {askingOrder,askGemini,chooseGeminiModels,classifyGeminiError,cleanGeminiKey,connectGemini,forgetGeminiKey,geminiKey,geminiRepair,saveGeminiKey} from '../../src/components/lab/aiProviders/gemini';

const key='test-key-never-a-real-credential-12345';
const model=(id:string,methods=['generateContent'])=>({name:`models/${id}`,supportedGenerationMethods:methods,inputTokenLimit:1048576,outputTokenLimit:65536});
const reply=(data:unknown,status=200)=>({ok:status<400,status,json:async()=>data} as Response);
const answer=(text:string,finishReason='STOP')=>reply({candidates:[{content:{parts:[{text}]},finishReason}],usageMetadata:{promptTokenCount:9,candidatesTokenCount:2}});
const flash=[{id:'gemini-3.8-flash',inputTokens:1048576,outputTokens:65536},{id:'gemini-3.6-flash',inputTokens:1048576,outputTokens:65536}];
beforeEach(()=>forgetGeminiKey());
afterEach(()=>{jest.restoreAllMocks();sessionStorage.clear();localStorage.clear();});

test('picks stable Flash models, newest first, and never a preview, image or paid one',()=>{
  const ids=chooseGeminiModels([model('gemini-3.5-flash-lite'),model('gemini-3.6-flash'),model('gemini-3-flash-preview'),model('gemini-3.8-pro'),model('gemini-3.8-flash'),model('gemini-3.8-flash-image'),model('gemini-3.7-flash',['countTokens']),model('gemini-2.5-flash')]).map(entry=>entry.id);
  expect(ids).toEqual(['gemini-3.8-flash','gemini-3.6-flash','gemini-3.5-flash-lite']);
});
test('sends the key only in a header to Google, never in the address or the prompt',async()=>{
  global.fetch=jest.fn(async()=>answer('OK'));
  await askGemini('hello',{key,models:flash});
  const [url,options]=(fetch as jest.Mock).mock.calls[0];
  expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent');
  expect(url).not.toContain(key);expect(options.body).not.toContain(key);expect(options.headers['x-goog-api-key']).toBe(key);expect(options.credentials).toBe('omit');
});
test('names each failure the reader can act on',()=>{
  const invalid={error:{status:'INVALID_ARGUMENT',details:[{reason:'API_KEY_INVALID'}]}};
  expect(classifyGeminiError(400,invalid)).toBe('invalid-key');
  expect(classifyGeminiError(401,{error:{status:'UNAUTHENTICATED'}})).toBe('not-active');
  expect(classifyGeminiError(403,{error:{message:'FREE_TIER_VERIFICATION_REQUIRED'}})).toBe('verification');
  expect(classifyGeminiError(403,{error:{status:'PERMISSION_DENIED'}})).toBe('denied');
  expect(classifyGeminiError(429,{})).toBe('quota');
  expect(classifyGeminiError(400,{error:{message:'User location is not supported for the API use.'}})).toBe('region');
  expect(classifyGeminiError(503,undefined)).toBe('busy');
});
test('waits for a new key to become active, then remembers it on this device',async()=>{
  let asked=0;const onWaiting=jest.fn();
  global.fetch=jest.fn(async(url:any)=>String(url).includes('/models?')?reply({models:[model('gemini-3.8-flash')]}):++asked<3?reply({error:{status:'UNAUTHENTICATED'}},401):answer('OK'));
  await connectGemini(` "${key}"\n`,{delays:[0,0,0],onWaiting});
  expect(onWaiting).toHaveBeenCalledTimes(2);expect(geminiKey()).toBe(key);expect(localStorage.length).toBe(1);
});
test('a wrong key fails at once and is not kept',async()=>{
  const key='another-key-never-a-real-credential';
  global.fetch=jest.fn(async()=>reply({error:{details:[{reason:'API_KEY_INVALID'}]}},400));
  await expect(connectGemini(key,{delays:[0]})).rejects.toMatchObject({problem:'invalid-key'});
  expect(fetch).toHaveBeenCalledTimes(1);expect(geminiKey()).toBe('');
});
test('a key for this visit only never reaches permanent storage',()=>{
  saveGeminiKey(key,true);saveGeminiKey(key,false);
  expect(localStorage.length).toBe(0);expect(geminiKey()).toBe(key);
  forgetGeminiKey();expect(geminiKey()).toBe('');
});
test('moves to the next free model when one runs out, but not for a refused key',async()=>{
  global.fetch=jest.fn(async(url:any)=>String(url).includes('3.8')?reply({error:{}},429):answer('OK'));
  await expect(askGemini('hi',{key,models:flash})).resolves.toMatchObject({model:'gemini-3.6-flash'});
  global.fetch=jest.fn(async()=>reply({error:{}},403));
  await expect(askGemini('hi',{key,models:flash})).rejects.toMatchObject({problem:'denied'});expect(fetch).toHaveBeenCalledTimes(1);
});
test('refuses a reply that was cut off instead of offering half an edit',async()=>{
  global.fetch=jest.fn(async()=>answer('<<<FILE main.tex','MAX_TOKENS'));
  await expect(askGemini('hi',{key,models:flash})).rejects.toMatchObject({problem:'too-long'});
});
test('asks a second model when the first is quiet, and uses whichever answers first',async()=>{
  const asked:string[]=[];let slowStopped=false;
  global.fetch=jest.fn((url:any,options:any)=>{asked.push(String(url));return String(url).includes('3.8')?new Promise<Response>((_,reject)=>options.signal.addEventListener('abort',()=>{slowStopped=true;reject(new Error('stopped'));})):Promise.resolve(answer('OK'));}) as any;
  await expect(askGemini('hi',{key,models:flash,patience:10})).resolves.toMatchObject({model:'gemini-3.6-flash'});
  expect(asked).toHaveLength(2);expect(slowStopped).toBe(true);
});
test('says Gemini is busy when every model is, and stops when the reader cancels',async()=>{
  global.fetch=jest.fn(async()=>reply({error:{}},503));
  await expect(askGemini('hi',{key,models:flash,retryDelays:[1,1]})).rejects.toMatchObject({problem:'busy'});
  expect(global.fetch).toHaveBeenCalledTimes(flash.length*3);
  const control=new AbortController();global.fetch=jest.fn(()=>new Promise<Response>(()=>{})) as any;
  const pending=askGemini('hi',{key,models:flash,signal:control.signal});control.abort(new Error('cancelled'));await expect(pending).rejects.toThrow('cancelled');
});
test('answers without the speed setting when a model does not accept it',async()=>{
  global.fetch=jest.fn(async(_url:any,options:any)=>JSON.parse(options.body).generationConfig.thinkingConfig?reply({error:{status:'INVALID_ARGUMENT'}},400):answer('OK'));
  await expect(askGemini('hi',{key,models:flash.slice(0,1)})).resolves.toMatchObject({text:'OK'});
});
test('turns a reply into an edit the reader can review',async()=>{
  saveGeminiKey(key,false);
  global.fetch=jest.fn(async(url:any)=>String(url).includes('/models?')?reply({models:[model('gemini-3.8-flash')]}):answer('Misspelled.\n<<<FILE main.tex\n<<<FIND\n$\\fra{1}{2}$\n<<<REPLACE\n$\\frac{1}{2}$\n<<<END'));
  const result=await geminiRepair({files:[{path:'main.tex',content:'$\\fra{1}{2}$'}],log:'! Undefined control sequence.'});
  expect(result.edits).toEqual([{path:'main.tex',base:'$\\fra{1}{2}$',content:'$\\frac{1}{2}$'}]);expect(result.model).toBe('gemini-3.8-flash');
});
test('cleans what a paste drags along',()=>expect(cleanGeminiKey(" 'abc def'\n")).toBe('abcdef'));
test('waits and asks again when every model was busy, but never a model whose limit is used up',async()=>{
  const asked:string[]=[];
  global.fetch=jest.fn(async(url:any)=>{const id=String(url).match(/models\/([^:]+)/)![1];asked.push(id);if(id===flash[0].id)return reply({error:{}},429);return asked.length<4?reply({error:{}},503):answer('OK');}) as any;
  const switched=jest.fn();await expect(askGemini('hi',{key,models:flash.slice(0,2),retryDelays:[1,1],onSwitch:switched})).resolves.toMatchObject({model:flash[1].id});
  expect(asked.filter(id=>id===flash[0].id)).toHaveLength(1);expect(switched).toHaveBeenCalledWith(flash[1].id);
});
test('asks a light model second, because the large ones are busy together',()=>{
  const at=(id:string)=>({id,inputTokens:1,outputTokens:1});
  expect(askingOrder(['gemini-3.8-flash','gemini-3.7-flash','gemini-3.5-flash-lite'].map(at)).map(m=>m.id)).toEqual(['gemini-3.8-flash','gemini-3.5-flash-lite','gemini-3.7-flash']);
});
test('never waits without an end: neither for the list of models nor for a second try',async()=>{
  jest.useFakeTimers();
  const silent=(options:any)=>new Promise<Response>((_,reject)=>options.signal.addEventListener('abort',()=>reject(new Error('stopped'))));
  global.fetch=jest.fn((_url:any,options:any)=>silent(options)) as any;
  const listing=expect(askGemini('hi',{key:'a-key-that-was-not-used-before-1'})).rejects.toMatchObject({problem:'busy'});
  await jest.advanceTimersByTimeAsync(12000);await listing;
  saveGeminiKey('a-key-that-was-not-used-before-2',false);let answers=0;
  global.fetch=jest.fn((url:any,options:any)=>String(url).includes('/models?')?Promise.resolve(reply({models:[model('gemini-3.8-flash')]})):answers++?silent(options):
    new Promise<Response>(resolve=>setTimeout(()=>resolve(answer('Retyped.\n<<<FILE main.tex\n<<<FIND\nnot in the file\n<<<REPLACE\nx\n<<<END')),70000))) as any;
  const start=Date.now();let took=0;
  const repairing=geminiRepair({files:[{path:'main.tex',content:'$\\fra{1}{2}$'}],log:''}).catch(error=>{took=Date.now()-start;return error;});
  await jest.advanceTimersByTimeAsync(200000);expect((await repairing).problem).toBe('busy');expect(answers).toBe(2);expect(took).toBeLessThanOrEqual(90000);jest.useRealTimers();
});
