import assert from 'node:assert/strict';
import {test} from 'node:test';
import {generateKeyPairSync,randomBytes,createHash,createHmac} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import * as Y from 'yjs';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import * as sync from 'y-protocols/sync';
import {projectId,safePath} from '../src/model';

test('project IDs are stable and repository paths remain bounded',()=>{
  assert.equal(projectId(42),'00000000-0000-4000-8000-00000000002a');
  assert.equal(safePath('/figures/測量.png'),'figures/測量.png');
  for(const path of ['../private','a/../b','a\\b','.github/workflows/run.yml','.vocaldive/state.bin','a/.git/config','a//b','x\u0000'])assert.throws(()=>safePath(path));
  assert.throws(()=>projectId(-1));
});

test('GitHub-backed collaboration, push notifications and conflict recovery',async t=>{
  let writable=true,admin=true,branch:string|null=null,counter=0;
  const next=()=> (++counter).toString(16).padStart(40,'0');
  const blobs=new Map<string,Uint8Array>(),trees=new Map<string,Map<string,{sha:string;size:number}>>(),commits=new Map<string,{tree:{sha:string};parents:string[]}>();
  const repo={id:42,full_name:'student/report',private:true,default_branch:'main',permissions:{push:true,admin:true}};
  function blob(bytes:Uint8Array){const sha=createHash('sha1').update(bytes).digest('hex');blobs.set(sha,bytes);return sha;}
  function makeCommit(tree:Map<string,{sha:string;size:number}>,parent:string|null){const treeSha=next();trees.set(treeSha,tree);const sha=next();commits.set(sha,{tree:{sha:treeSha},parents:parent?[parent]:[]});return sha;}
  const fakeGithub=async(request:Request)=>{
    const path=new URL(request.url).pathname,method=request.method;
    const ok=(data:unknown,status=200)=>Response.json(data,{status});
    if(path==='/user/installations')return ok({installations:[{id:1}]});
    if(path==='/user/installations/1/repositories')return ok({repositories:[{...repo,permissions:{push:writable}}]});
    if(path==='/repos/student/report')return ok({...repo,permissions:{push:writable,admin}});
    if(path==='/app/installations/1/access_tokens')return ok({token:'installation-test-token'});
    if(path==='/repos/student/report/git/ref/heads/main')return branch?ok({object:{sha:branch}}):ok({message:'Not Found'},404);
    if(path==='/repos/student/report/contents/.vocaldive/README.md') {
      const data=await request.json() as any,bytes=Uint8Array.from(Buffer.from(data.content,'base64')),sha=blob(bytes);
      branch=makeCommit(new Map([['.vocaldive/README.md',{sha,size:bytes.length}]]),null);return ok({commit:{sha:branch}});
    }
    if(path==='/repos/student/report/git/blobs'&&method==='POST'){const data=await request.json() as any;return ok({sha:blob(Uint8Array.from(Buffer.from(data.content,'base64')))});}
    const bm=path.match(/\/git\/blobs\/([a-f0-9]{40})$/);
    if(bm){const bytes=blobs.get(bm[1]);return bytes?ok({content:Buffer.from(bytes).toString('base64'),size:bytes.length}):ok({},404);}
    if(path==='/repos/student/report/git/trees'&&method==='POST') {
      const data=await request.json() as any,tree=new Map<string,{sha:string;size:number}>(data.base_tree?trees.get(data.base_tree):[]);
      for(const entry of data.tree){if(entry.sha===null)tree.delete(entry.path);else tree.set(entry.path,{sha:entry.sha,size:blobs.get(entry.sha)!.length});}
      const sha=next();trees.set(sha,tree);return ok({sha});
    }
    const tm=path.match(/\/git\/trees\/([a-f0-9]{40})$/);
    if(tm){const tree=trees.get(commits.get(tm[1])?.tree.sha||tm[1]);return tree?ok({tree:Array.from(tree,([path,file])=>({path,type:'blob',...file})),truncated:false}):ok({},404);}
    if(path==='/repos/student/report/git/commits'&&method==='POST') {const data=await request.json() as any,sha=next();commits.set(sha,{tree:{sha:data.tree},parents:data.parents});return ok({sha});}
    const cm=path.match(/\/git\/commits\/([a-f0-9]{40})$/);
    if(cm)return commits.has(cm[1])?ok(commits.get(cm[1])):ok({},404);
    const invited=path.match(/^\/repos\/student\/report\/collaborators\/([^/]+)$/);
    if(invited&&method==='PUT') {
      if(invited[1]==='alreadythere')return new Response(null,{status:204});
      return ok({id:909,repository:{full_name:'student/report'},inviter:{login:'student'}},201);
    }
    if(path==='/user/repository_invitations'&&method==='GET')return ok([{id:909,repository:{full_name:'student/report'},inviter:{login:'student'}}]);
    if(path==='/user/repository_invitations/909'&&method==='PATCH')return new Response(null,{status:204});
    if(path==='/repos/student/report/git/refs/heads/main'&&method==='PATCH') {const data=await request.json() as any;if(data.force||commits.get(data.sha)?.parents[0]!==branch)return ok({},422);branch=data.sha;return ok({object:{sha:branch}});}
    throw new Error(`Unexpected outbound request ${method} ${path}`);
  };
  const privateKey=generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({format:'pem',type:'pkcs8'}).toString();
  const mf=new Miniflare(convertV4MiniflareOptions({modules:true,script:readFileSync(new URL('../.test-build/legacy/index.js',import.meta.url),'utf8'),compatibilityDate:'2026-12-19',durableObjects:{AUTH:{className:'AuthStore',useSQLite:true},REPORTS:{className:'ReportRoom',useSQLite:true}},bindings:{APP_ORIGIN:'https://www.vocaldive.com',API_ORIGIN:'https://lab-api.vocaldive.com',APP_PATH:'/AzTex/',GITHUB_APP_ID:'1',GITHUB_CLIENT_ID:'test-id',GITHUB_CLIENT_SECRET:'test-secret',GITHUB_PRIVATE_KEY:privateKey,GITHUB_WEBHOOK_SECRET:'webhook-test-secret',GITHUB_APP_SLUG:'test-app',SESSION_KEY:randomBytes(32).toString('base64')},outboundService:fakeGithub as any}));
  const sessionKey=crypto.randomUUID()+crypto.randomUUID();
  const sessionCookie=`__Host-vocaldive_session=${sessionKey}`;
  const id=projectId(repo.id),prefix=`/projects/${id}`;
  const request=(path:string,init:RequestInit={})=>mf.dispatchFetch(`https://lab-api.vocaldive.com${path}`,{...init,headers:{Origin:'https://www.vocaldive.com',Cookie:sessionCookie,...init.headers}} as any);
  const post=(path:string,body:unknown)=>request(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const sockets:any[]=[];
  try {
    const auth=await mf.getDurableObjectNamespace('AUTH');
    const authStub=auth.get(auth.idFromName('auth-v1'));
    await authStub.fetch(`https://internal/${encodeURIComponent(`session:${sessionKey}`)}`,{method:'PUT',body:JSON.stringify({id:'7',login:'student',token:'user-test-token',tokenExpires:Date.now()+3600000,refreshExpires:Date.now()+3600000,expires:Date.now()+3600000})});
    await t.test('requires sign-in and rejects cross-origin writes',async()=>{
      assert.equal((await mf.dispatchFetch(`https://lab-api.vocaldive.com${prefix}/status`)).status,401);
      assert.equal((await request('/projects/open',{method:'POST',headers:{Origin:'https://untrusted.example'},body:JSON.stringify({fullName:repo.full_name})})).status,403);
      writable=false;assert.equal((await post('/projects/open',{fullName:repo.full_name})).status,403);writable=true;
    });
    await t.test('opens only the authorized private report',async()=>{
      const response=await post('/projects/open',{fullName:repo.full_name});assert.equal(response.status,200,await response.clone().text());
      assert.equal((await response.json() as any).id,id);
      assert.equal((await post(`${prefix}/open`,{repo:{id:99}})).status,404);
      assert.equal((await post(`${prefix}/initialize`,{})).status,200);
    });
    const docId=crypto.randomUUID(),mainDoc=new Y.Doc(),metadata=new Y.Doc();
    mainDoc.getText('codemirror').insert(0,'Original report\n');
    metadata.getMap('data').set('documents',[{id:docId,name:'/main.tex'}]);
    metadata.getMap('data').set('projectMetadata',{name:'Report',type:'latex',mainFile:'/main.tex',latexEngine:'busytex-xetex'});
    await t.test('uploads files with conflict checks and atomically links shared text',async()=>{
      const response=await request(`${prefix}/files/main.tex`,{method:'PUT',headers:{'If-Match':'new','X-File-Meta':JSON.stringify({documentId:docId})},body:'Original report\n'});
      assert.equal(response.status,200,await response.clone().text());
      assert.equal((await request(`${prefix}/files/main.tex`,{method:'PUT',headers:{'If-Match':'new'},body:'overwrite'})).status,409);
      for(const [name,doc] of [['yjs_metadata',metadata],[`yjs_${docId}`,mainDoc]] as const)assert.equal((await request(`${prefix}/state/${name}`,{method:'PUT',body:Y.encodeStateAsUpdate(doc)})).status,200);
      assert.equal((await post(`${prefix}/ready`,{})).status,200);
    });
    await t.test('two collaborators opening a new text file receive one shared document',async()=>{
      assert.equal((await request(`${prefix}/files/refer.bib`,{method:'PUT',headers:{'If-Match':'new'},body:'@article{test,title={Report}}'})).status,200);
      const responses=await Promise.all([post(`${prefix}/link`,{path:'refer.bib'}),post(`${prefix}/link`,{path:'refer.bib'})]);
      const results=await Promise.all(responses.map(r=>r.json())) as any[];assert.ok(results[0].documentId);assert.equal(results[0].documentId,results[1].documentId);
      const doc=new Y.Doc();Y.applyUpdate(doc,Buffer.from(results[0].state,'base64'));assert.equal(doc.getText('codemirror').toString(),'@article{test,title={Report}}');doc.destroy();
    });
    let eventMessages:any[]=[];
    await t.test('pushes notifications over a live event connection',async()=>{
      const response=await request(`/events/${id}`,{headers:{Upgrade:'websocket'}});assert.equal(response.status,101);
      const socket=response.webSocket!;sockets.push(socket);socket.addEventListener('message',e=>{eventMessages.push(JSON.parse(String(e.data)));});socket.accept();
    });
    async function waitUntil(fn:()=>boolean){for(let i=0;i<100;i++){if(fn())return;await new Promise(r=>setTimeout(r,10));}assert.ok(fn(),'Timed out waiting for collaboration');}
    async function client(){
      const response=await request(`/ws/${id}/yjs_${docId}`,{headers:{Upgrade:'websocket'}});assert.equal(response.status,101);
      const socket=response.webSocket!,doc=new Y.Doc();sockets.push(socket);
      socket.addEventListener('message',e=>{const bytes=new Uint8Array(e.data as ArrayBuffer),input=decoding.createDecoder(bytes);if(decoding.readVarUint(input)!==0)return;const output=encoding.createEncoder();encoding.writeVarUint(output,0);sync.readSyncMessage(input,output,doc,socket);if(encoding.length(output)>1)socket.send(encoding.toUint8Array(output));});
      doc.on('update',(update,origin)=>{if(origin===socket)return;const out=encoding.createEncoder();encoding.writeVarUint(out,0);sync.writeUpdate(out,update);socket.send(encoding.toUint8Array(out));});
      socket.accept();const out=encoding.createEncoder();encoding.writeVarUint(out,0);sync.writeSyncStep1(out,doc);socket.send(encoding.toUint8Array(out));
      await waitUntil(()=>doc.getText('codemirror').length>0);return doc;
    }
    let clients:Y.Doc[]=[];
    await t.test('merges simultaneous edits from three independent clients',async()=>{
      clients=await Promise.all([client(),client(),client()]);
      clients[0].getText('codemirror').insert(0,'Alice ');clients[1].getText('codemirror').insert(0,'Bob ');clients[2].getText('codemirror').insert(0,'Carol ');
      await waitUntil(()=>clients.every(d=>d.getText('codemirror').toString()===clients[0].getText('codemirror').toString()&&d.getText('codemirror').toString().includes('Carol')&&d.getText('codemirror').toString().includes('Bob')&&d.getText('codemirror').toString().includes('Alice')));
    });
    let firstHead:string;
    await t.test('backs up the merged text and recoverable shared state as one Git commit',async()=>{
      const response=await post(`${prefix}/backup`,{});assert.equal(response.status,200,await response.clone().text());const status=await response.json() as any;
      assert.equal(status.generation,status.savedGeneration);assert.ok(status.savedAt);firstHead=branch!;
      const tree=trees.get(commits.get(branch!)!.tree.sha)!;
      assert.equal(Buffer.from(blobs.get(tree.get('main.tex')!.sha)!).toString(),clients[0].getText('codemirror').toString());
      assert.ok(tree.has('.vocaldive/project.json'));assert.ok(tree.has(`.vocaldive/state/yjs_${docId}.bin`));
    });
    await t.test('verifies GitHub webhooks and pushes external-change events',async()=>{
      const tree=new Map(trees.get(commits.get(branch!)!.tree.sha));const bytes=new TextEncoder().encode('Incoming GitHub version\n');tree.set('main.tex',{sha:blob(bytes),size:bytes.length});branch=makeCommit(tree,branch);
      const body=JSON.stringify({repository:{id:repo.id},after:branch,ref:'refs/heads/main'});
      assert.equal((await mf.dispatchFetch('https://lab-api.vocaldive.com/webhook',{method:'POST',body,headers:{'X-GitHub-Event':'push','X-Hub-Signature-256':'sha256='+'0'.repeat(64)}})).status,401);
      const signature='sha256='+createHmac('sha256','webhook-test-secret').update(body).digest('hex');
      assert.equal((await mf.dispatchFetch('https://lab-api.vocaldive.com/webhook',{method:'POST',body,headers:{'X-GitHub-Event':'push','X-Hub-Signature-256':signature}})).status,200);
      await waitUntil(()=>eventMessages.some(m=>m.type==='external-change'));
      const status=await (await request(`${prefix}/status`)).json() as any;assert.equal(status.conflict,branch);assert.equal(status.head,firstHead!);
      await post(`${prefix}/backup`,{});assert.equal((await (await request(`${prefix}/status`)).json() as any).head,firstHead!);
    });
    await t.test('rejects stale review and integrates an explicitly reviewed result without force pushing',async()=>{
      let review=await (await request(`${prefix}/review`)).json() as any;
      assert.equal(review.files[0].theirs,'Incoming GitHub version\n');assert.ok(review.files[0].ours.includes('Alice'));
      clients[0].getText('codemirror').insert(0,'New collaborator edit\n');await new Promise(r=>setTimeout(r,50));
      const decisions=[{path:'main.tex',action:'merge',content:'Reviewed combined report\n'}];
      assert.equal((await post(`${prefix}/resolve`,{...review,decisions})).status,409);
      review=await (await request(`${prefix}/review`)).json();
      const response=await post(`${prefix}/resolve`,{...review,decisions});assert.equal(response.status,200,await response.clone().text());
      await waitUntil(()=>clients.every(d=>d.getText('codemirror').toString()==='Reviewed combined report\n'));
      assert.ok((await response.json() as any).recoveryId);assert.equal(commits.get(branch!)!.parents.length,1);
    });
    await t.test('applies reviewed AI proposals atomically and rejects stale source text',async()=>{
      const current=clients[0].getText('codemirror').toString();
      assert.equal((await post(`${prefix}/patch`,{edits:[{path:'main.tex',base:current,content:'AI result\n'},{path:'refer.bib',base:'Wrong base',content:'Changed'}]})).status,409);
      assert.equal(clients[0].getText('codemirror').toString(),current);
      const response=await post(`${prefix}/patch`,{edits:[{path:'main.tex',base:current,content:'Reviewed AI result\n'}]});assert.equal(response.status,200,await response.clone().text());
      await waitUntil(()=>clients.every(d=>d.getText('codemirror').toString()==='Reviewed AI result\n'));
      const recoveryId=(await response.json() as any).recoveryId;
      const recovery=await (await request(`${prefix}/recovery/${recoveryId}`)).json() as any;assert.ok(recovery.states[`yjs_${docId}`]);
    });
    await t.test('invites a collaborator from inside Aztex and accepts the invitation',async()=>{
      assert.equal((await post(`${prefix}/invite`,{login:'not a name'})).status,400);
      assert.equal((await post(`${prefix}/invite`,{login:'../../admin'})).status,400);
      const invited=await post(`${prefix}/invite`,{login:'labmate'});
      assert.equal(invited.status,200,await invited.clone().text());
      assert.deepEqual(await invited.json(),{state:'invited',login:'labmate',repo:'student/report'});
      assert.equal((await (await post(`${prefix}/invite`,{login:'alreadythere'})).json() as any).state,'member');
      const pending=await (await request('/invitations')).json() as any;
      assert.deepEqual(pending.invitations,[{id:909,full_name:'student/report',inviter:'student'}]);
      assert.equal((await post('/invitations/909')).status,200);
    });
    await t.test('only a repository admin can invite',async()=>{
      admin=false;assert.equal((await post(`${prefix}/invite`,{login:'labmate'})).status,403);admin=true;
    });
    await t.test('revoked repository membership blocks new requests',async()=>{writable=false;assert.equal((await request(`${prefix}/status`)).status,403);writable=true;});
    clients.forEach(d=>d.destroy());mainDoc.destroy();metadata.destroy();
  }finally{for(const socket of sockets)try{socket.close();}catch{}await mf.dispose();}
});
