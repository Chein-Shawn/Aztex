import assert from 'node:assert/strict';
import {test} from 'node:test';
import {access} from 'node:fs/promises';
import {startBridge,proposeRepair,reportPath,validateFiles} from './bridge.mjs';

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
