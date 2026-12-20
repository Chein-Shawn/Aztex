import assert from 'node:assert/strict';
import {test} from 'node:test';
import {access} from 'node:fs/promises';
import {startBridge,proposeRepair,reportPath,validateFiles,describeCodexError} from './bridge.mjs';
import {existsSync} from 'node:fs';
import {join} from 'node:path';

test('accepts report source paths and rejects credentials/configuration paths',()=>{
  assert.equal(reportPath('chapters/實驗.tex'),'chapters/實驗.tex');
  for(const value of ['../auth.json','/tmp/report.tex','.codex/config.txt','a\\b.tex','AGENTS.md','images/photo.png'])assert.throws(()=>reportPath(value));
  assert.throws(()=>validateFiles([{path:'x.tex',content:'a'},{path:'x.tex',content:'b'}]));
});
class FakeRPC {
  listeners=new Set();closed=false;calls=[];
  constructor(account='chatgpt',edits=[{path:'main.tex',content:'Corrected report'}]){this.account=account;this.edits=edits;}
  async initialize(){}
  async call(method,params){
    this.calls.push({method,params});
    if(method==='account/read')return {account:{type:this.account}};
    if(method==='thread/start'){this.cwd=params.cwd;assert.equal(params.sandbox,'read-only');return {thread:{id:'test-thread'}};}
    if(method==='turn/start'){
      assert.equal(params.sandboxPolicy.networkAccess,false);
      queueMicrotask(()=>{for(const fn of [...this.listeners])fn({method:'item/completed',params:{threadId:'test-thread',item:{type:'agentMessage',text:JSON.stringify({explanation:'Repair explanation',edits:this.edits})}}});for(const fn of [...this.listeners])fn({method:'turn/completed',params:{threadId:'test-thread',turn:{status:'completed'}}});});return {};
    }
    throw new Error('Unexpected method');
  }
  close(){this.closed=true;}
}
test('returns a review proposal and cleans its isolated working copy',async()=>{
  const rpc=new FakeRPC();
  const result=await proposeRepair({files:[{path:'main.tex',content:'Original report'}],prompt:'Repair',log:'Missing bracket'},{rpc});
  assert.deepEqual(result.edits,[{path:'main.tex',base:'Original report',content:'Corrected report'}]);
  assert.ok(rpc.closed);await assert.rejects(access(rpc.cwd));
});
test('rejects API-key billing before starting a model turn',async()=>{
  const rpc=new FakeRPC('apiKey');
  await assert.rejects(proposeRepair({files:[{path:'main.tex',content:'Original'}],prompt:'Repair',log:''},{rpc}),/API-key/);
  assert.ok(!rpc.calls.some(c=>c.method==='turn/start'));assert.ok(rpc.closed);
});
test('rejects edits to files outside the reviewed source set',async()=>{
  const rpc=new FakeRPC('chatgpt',[{path:'another.tex',content:'Unrequested'}]);
  await assert.rejects(proposeRepair({files:[{path:'main.tex',content:'Original'}],prompt:'Repair',log:''},{rpc}),/unsupported/);
});
test('local HTTP bridge requires the exact site origin and temporary pairing token',async()=>{
  let calls=0;const {server,token}=startBridge({port:0,repair:async()=>{calls++;return {explanation:'test',edits:[]};}});
  await new Promise(resolve=>server.once('listening',resolve));
  const base=`http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal((await fetch(`${base}/health`,{headers:{Origin:'https://untrusted.example',Authorization:`Bearer ${token}`}})).status,403);
    assert.equal((await fetch(`${base}/health`,{headers:{Origin:'https://www.vocaldive.com'}})).status,401);
    assert.equal((await fetch(`${base}/health`,{headers:{Origin:'https://www.vocaldive.com',Authorization:`Bearer ${token}`}})).status,200);
    assert.equal(calls,0);
  }finally{await new Promise(resolve=>server.close(resolve));}
});

test('pairing consent is bound to local origin, single use and the official return site',async()=>{
  const {server}=startBridge({port:0});await new Promise(resolve=>server.once('listening',resolve));const base=`http://127.0.0.1:${server.address().port}`;
  try{
    const page=await fetch(base+'/connect?project=00000000-0000-4000-8000-000000000001');assert.equal(page.status,200);assert.match(page.headers.get('content-security-policy'),/form-action 'self'/);const html=await page.text(),nonce=html.match(/name="nonce" value="([\w-]+)"/)[1];
    assert.equal((await fetch(base+'/connect',{method:'POST',headers:{Origin:'https://evil.example'},body:'nonce='+nonce})).status,403);
    const allowed=await fetch(base+'/connect',{method:'POST',headers:{Origin:base},body:'nonce='+nonce,redirect:'manual'});assert.equal(allowed.status,303);const url=new URL(allowed.headers.get('location'));assert.equal(url.origin,'https://www.vocaldive.com');assert.equal(url.pathname,'/AzTex/');assert.match(url.hash,/project=00000000-0000-4000-8000-000000000001/);
    assert.equal((await fetch(base+'/connect',{method:'POST',headers:{Origin:base},body:'nonce='+nonce,redirect:'manual'})).status,403);
    assert.equal((await fetch(base+'/connect?project=../../auth.json')).status,400);
  }finally{await new Promise(resolve=>server.close(resolve));}
});
test('valid cached ChatGPT login is reused without opening a sign-in page',async()=>{
  const rpc=new FakeRPC(),opened=[];const {server,token}=startBridge({port:0,rpcFactory:()=>rpc,openUrl:url=>opened.push(url)});await new Promise(resolve=>server.once('listening',resolve));const base=`http://127.0.0.1:${server.address().port}`;
  try{const result=await fetch(base+'/login',{method:'POST',headers:{Origin:'https://www.vocaldive.com',Authorization:`Bearer ${token}`}});assert.deepEqual(await result.json(),{state:'ready'});assert.equal(opened.length,0);assert.equal(rpc.calls.find(c=>c.method==='account/read').params.refreshToken,true);assert.ok(!rpc.calls.some(c=>c.method==='account/login/start'));}finally{await new Promise(resolve=>server.close(resolve));}
});

test('reports the official reason a Codex turn failed instead of a generic message',()=>{
  assert.match(describeCodexError({message:'You’ve hit your usage limit.',codexErrorInfo:'usageLimitExceeded'}),/用量已達上限/);
  assert.match(describeCodexError({message:'Model unavailable.'}),/Model unavailable\./);
  assert.equal(describeCodexError(undefined),'Codex did not complete the requested edit');
});

test('status endpoint reports a running helper to the site without a pairing token',async()=>{
  const {server}=startBridge({port:0,repair:async()=>({explanation:'',edits:[]})});
  await new Promise(resolve=>server.once('listening',resolve));
  const base=`http://127.0.0.1:${server.address().port}`;
  const allowed=await fetch(`${base}/status`,{headers:{Origin:'https://www.vocaldive.com'}});
  assert.equal(allowed.status,200);
  const value=await allowed.json();
  assert.equal(value.running,true);
  assert.equal(Object.keys(value).includes('token'),false);
  const blocked=await fetch(`${base}/status`,{headers:{Origin:'https://example.com'}});
  assert.equal(blocked.status,403);
  server.close();
});

test('an attached PDF reaches the model as a file, and anything that is not a PDF is refused',async()=>{
  const {proposeRepair}=await import('./bridge.mjs');
  const pdf=Buffer.concat([Buffer.from('%PDF-1.7\n'),Buffer.alloc(32,0x20)]).toString('base64');
  let sent,cwd,pdfOnDisk=false;
  const rpc={
    listeners:new Set(),
    async initialize(){},
    close(){},
    async call(method,params){
      if(method==='account/read')return {account:{type:'chatgpt'}};
      if(method==='thread/start'){cwd=params.cwd;return {thread:{id:'t1'}};}
      if(method==='turn/start') {
        sent=JSON.parse(params.input[0].text);
        for(const listener of this.listeners)listener({method:'turn/completed',params:{threadId:'t1',turn:{status:'completed'}}});
        return {};
      }
      return {};
    },
  };
  // The agent message carries the proposal; emit it before the turn completes.
  const originalCall=rpc.call.bind(rpc);
  rpc.call=async(method,params)=>{
    if(method==='turn/start') {
      sent=JSON.parse(params.input[0].text);
      // The directory is cleaned up when proposeRepair returns, so look now.
      pdfOnDisk=existsSync(join(cwd,'compiled-output.pdf'));
      for(const listener of [...rpc.listeners])listener({method:'item/completed',params:{threadId:'t1',item:{type:'agentMessage',text:JSON.stringify({explanation:'ok',edits:[]})}}});
      for(const listener of [...rpc.listeners])listener({method:'turn/completed',params:{threadId:'t1',turn:{status:'completed'}}});
      return {};
    }
    return originalCall(method,params);
  };

  const files=[{path:'main.tex',content:'\\documentclass{article}'}];
  const result=await proposeRepair({files,prompt:'fix it',log:'error',pdf:{name:'report.pdf',base64:pdf}},{rpc});
  assert.equal(result.explanation,'ok');
  assert.match(sent.compiledPdf,/compiled-output\.pdf/);
  assert.ok(pdfOnDisk,'the PDF is written beside the source Codex reads');

  for(const bad of [{name:'x.pdf',base64:'not base64!!'},{name:'x.pdf',base64:Buffer.from('plain text').toString('base64')},{name:'x.pdf',base64:''}])
    await assert.rejects(proposeRepair({files,prompt:'p',log:'l',pdf:bad},{rpc}),/PDF/);

  // With no attachment the model is told nothing about a PDF.
  await proposeRepair({files,prompt:'p',log:'l'},{rpc});
  assert.equal(sent.compiledPdf,undefined);
  assert.equal(pdfOnDisk,false);
});
