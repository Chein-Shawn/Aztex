import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {randomBytes,generateKeyPairSync,createHmac} from 'node:crypto';
import {EncryptJWT} from 'jose';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';

test('thin service authenticates peers and forwards notifications without a report/user database',async t=>{
  const secret=randomBytes(32),repo={id:42,full_name:'student/report',private:true,default_branch:'main',permissions:{push:true}};
  let canWrite=true,isAdmin=true,marks=new Map<string,string>(),grantsAdmin=true;const asked:{path:string;auth:string|null;body:any}[]=[];
  const head='c'.repeat(40),snapshots=new Map<string,any[]>(),trees=new Map<string,any[]>();
  let previewSourceCommit=head;
  const entry=(path:string,sha:string,size=9)=>({type:'blob',mode:'100644',path,sha,size});
  const files=[entry('main.tex','main'),entry('img/圖.png','picture',4)];
  const source=[...files,entry('.vocaldive/project.json','manifest'),entry('private-notes.txt','secret')];
  const outbound=async(request:Request)=>{
    const path=new URL(request.url).pathname;
    if(path==='/login/oauth/access_token')return Response.json({access_token:'user-token',expires_in:3600,refresh_token:'refresh-test',refresh_token_expires_in:86400});
    if(path==='/user')return Response.json({id:7,login:'student'});
    if(path==='/repos/student/report')return Response.json({...repo,permissions:{push:canWrite,admin:isAdmin}});
    const invited=path.match(/^\/repos\/student\/report\/collaborators\/([^/]+)$/);
    if(invited&&request.method==='PUT')return invited[1]==='alreadythere'?new Response(null,{status:204}):Response.json({id:909},{status:201});
    if(path==='/user/repository_invitations'&&request.method==='GET')return Response.json([{id:909,repository:{full_name:'owner/shared'},inviter:{login:'owner'}}]);
    if(path==='/user/repository_invitations/909'&&request.method==='PATCH')return new Response(null,{status:204});
    if(path==='/user/installations')return Response.json({installations:[{id:1}]});
    if(path==='/user/installations/1/repositories')return Response.json({repositories:[repo]});
    const auth=request.headers.get('Authorization'),sent=request.method==='POST'||request.method==='PUT'?await request.json().catch(()=>null) as any:null;asked.push({path,auth,body:sent});
    if(path==='/app/installations/1/access_tokens')return sent.permissions.administration&&!grantsAdmin?Response.json({},{status:422}):Response.json({token:`app-${Object.entries(sent.permissions).flat().join('-')}`});
    if(path==='/repos/student/report/git/ref/heads/main')return Response.json({ref:'refs/heads/main',object:{sha:head}});
    if(path==='/repos/student/report/git/refs'){marks.set(sent.ref,sent.sha);return Response.json({ref:sent.ref},{status:201});}
    if(path.startsWith('/repos/student/report/git/ref/aztex/share/')){const ref=path.replace('/repos/student/report/git/ref/','refs/');return marks.has(ref)?Response.json({ref,object:{sha:marks.get(ref)}}):Response.json({},{status:404});}
    if(path==='/repos/student/report/git/ref/aztex/preview-v2')return Response.json({object:{sha:'preview-head'}});
    if(path==='/repos/student/report/git/trees'&&request.method==='POST'){const sha='t'+trees.size;trees.set(sha,sent.tree);return Response.json({sha});}
    if(path==='/repos/student/report/git/commits'&&request.method==='POST'){const sha=String(snapshots.size+1).padStart(40,'0');snapshots.set(sha,trees.get(sent.tree)!);return Response.json({sha});}
    const role=path.match(/^\/repos\/student\/report\/collaborators\/([^/]+)\/permission$/);if(role)return Response.json({permission:'read'});
    if(path===`/repos/student/report/git/trees/${head}`)return Response.json({sha:'tree',tree:source});
    if(path==='/repos/student/report/git/trees/preview-head')return Response.json({tree:[entry('preview.pdf','pdf',7),entry('preview.json','preview-record'),entry('other.txt','other',1)]});
    if(path.startsWith('/repos/student/report/git/trees/'))return Response.json({tree:snapshots.get(path.split('/').pop()!)});
    if(path.startsWith('/repos/student/report/git/blobs/')){
      const sha=path.split('/').pop()!;
      if(request.headers.get('Accept')?.includes('.raw'))return new Response(sha==='picture'?'img/圖.png@frozen':sha==='pdf'?'preview.pdf@frozen':sha);
      const data=sha==='manifest'?{schema:2,files:files.map(({path,sha})=>({path,sha}))}:{schema:2,kind:'aztex-preview',sourceCommit:previewSourceCommit};
      return Response.json({encoding:'base64',content:Buffer.from(JSON.stringify(data)).toString('base64')});
    }
    throw new Error(`Unexpected outbound request ${path}`);
  };
  const key=generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({format:'pem',type:'pkcs8'}).toString();
  const mf=new Miniflare(convertV4MiniflareOptions({modules:true,script:readFileSync(new URL('../.test-build/peer/index.js',import.meta.url),'utf8'),compatibilityDate:'2026-12-19',durableObjects:{SIGNALS:{className:'SignalHub',useSQLite:true}},bindings:{APP_ORIGIN:'https://www.vocaldive.com',API_ORIGIN:'https://lab-api.vocaldive.com',APP_PATH:'/AzTex/',GITHUB_CLIENT_ID:'test-id',SESSION_KEY:secret.toString('base64'),GITHUB_APP_ID:'1',GITHUB_PRIVATE_KEY:key,GITHUB_WEBHOOK_SECRET:'webhook-secret'},outboundService:outbound as any}));
  const now=Date.now(),cookie=await new EncryptJWT({id:'7',login:'student',token:'user-token',tokenExpires:now+3600000,refreshExpires:now+3600000,expires:now+3600000}).setProtectedHeader({alg:'dir',enc:'A256GCM'}).setExpirationTime('1h').encrypt(secret);
  const headers={Origin:'https://www.vocaldive.com',Cookie:`__Host-aztex-login=${cookie}`};
  const request=(path:string,init:any={})=>mf.dispatchFetch(`https://lab-api.vocaldive.com${path}`,{...init,headers:{...headers,...init.headers}});
  const id='00000000-0000-4000-8000-00000000002a',sockets:any[]=[];
  try{
    await t.test('OAuth callback returns to the fixed Aztex path with a completion marker',async()=>{
      const begin=await mf.dispatchFetch('https://lab-api.vocaldive.com/auth/start',{redirect:'manual'});
      assert.equal(begin.status,302);
      const state=new URL(begin.headers.get('Location')!).searchParams.get('state')!;
      const stateCookie=begin.headers.get('Set-Cookie')!.split(';')[0];
      const finish=await mf.dispatchFetch(`https://lab-api.vocaldive.com/auth/callback?state=${encodeURIComponent(state)}&code=synthetic-code&redirect=https://evil.test`,{redirect:'manual',headers:{Cookie:stateCookie}});
      assert.equal(finish.status,302);assert.equal(finish.headers.get('Location'),'https://www.vocaldive.com/AzTex/?auth=complete');
      assert.match(finish.headers.get('Set-Cookie')! ,/HttpOnly/);
    });
    await t.test('OAuth callback rejects missing or forged state',async()=>{
      assert.equal((await mf.dispatchFetch('https://lab-api.vocaldive.com/auth/callback?state=forged&code=synthetic')).status,400);
    });
    await t.test('declares peer mode and has only a signaling binding',async()=>{
      const health=await (await request('/health')).json() as any;assert.equal(health.mode,'peer');assert.equal(health.storesReports,false);assert.equal(health.storesUsers,false);
      assert.equal((await request('/projects/open',{method:'POST'})).status,404);
    });
    await t.test('returns short-lived user access only to the signed-in exact origin',async()=>{
      assert.equal((await request('/auth/token',{method:'POST',headers:{Origin:'https://evil.test'}})).status,403);
      assert.equal((await mf.dispatchFetch('https://lab-api.vocaldive.com/auth/token',{method:'POST',headers:{Origin:headers.Origin}})).status,401);
      const result=await request('/auth/token',{method:'POST'});assert.equal(result.headers.get('Cache-Control'),'no-store');assert.equal((await result.json() as any).token,'user-token');
    });
    await t.test('invites a collaborator and accepts an invitation without leaving Aztex',async()=>{
      const post=(path:string,body:unknown)=>request(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
      assert.equal((await post('/invite',{repo:'student/report',login:'not a name'})).status,400);
      assert.equal((await post('/invite',{repo:'student/report',login:'../../admin'})).status,400);
      const invited=await post('/invite',{repo:'student/report',login:'labmate'});
      assert.equal(invited.status,200,await invited.clone().text());
      assert.deepEqual(await invited.json(),{state:'invited',login:'labmate',repo:'student/report'});
      assert.equal((await (await post('/invite',{repo:'student/report',login:'alreadythere'})).json() as any).state,'member');
      isAdmin=false;assert.equal((await post('/invite',{repo:'student/report',login:'labmate'})).status,403);isAdmin=true;
      const pending=await (await request('/invitations')).json() as any;
      assert.deepEqual(pending.invitations,[{id:909,full_name:'owner/shared',inviter:'owner'}]);
      assert.equal((await post('/invitations/909',{})).status,200);
      // A signed-out caller and a foreign origin are refused before GitHub is touched.
      assert.equal((await mf.dispatchFetch('https://lab-api.vocaldive.com/invitations',{headers:{Origin:headers.Origin}})).status,401);
      assert.equal((await request('/invitations',{headers:{Origin:'https://evil.test'}})).status,403);
    });
    await t.test('share links: made by the owner, limited in time and use, and turned off by removing the mark',async()=>{
      const post=(path:string,body:unknown,extra:any={})=>request(path,{method:'POST',body:JSON.stringify(body),headers:{'Content-Type':'application/json',...extra}});
      const visitor=(path:string,body:unknown)=>mf.dispatchFetch(`https://lab-api.vocaldive.com${path}`,{method:'POST',headers:{Origin:headers.Origin},body:JSON.stringify(body)});
      assert.equal((await visitor('/share',{repo:'student/report',kind:'view'})).status,401);
      isAdmin=false;assert.equal((await post('/share',{repo:'student/report',kind:'view'})).status,403);isAdmin=true;
      assert.equal((await post('/share',{repo:'student/report',kind:'owner'})).status,400);
      grantsAdmin=false;assert.equal((await post('/share',{repo:'student/report',kind:'edit'})).status,403);assert.equal(marks.size,0);grantsAdmin=true;
      const made=await post('/share',{repo:'student/report',kind:'view',title:'期末報告'});assert.equal(made.status,200,await made.clone().text());
      const view=await made.json() as any;assert.ok(view.expires-Date.now()<=86400000&&view.expires-Date.now()>86000000);assert.ok(!view.token.includes('student'));
      // The invitation shows who and what, and never where it is stored.
      const seen=await (await visitor('/shared',{token:view.token})).json() as any;assert.deepEqual(seen,{kind:'view',title:'期末報告',inviter:'student',expires:view.expires});
      const list=await (await visitor('/shared/files',{token:view.token})).json() as any;assert.deepEqual(list.files.map((f:any)=>f.path),['main.tex','img/圖.png']);assert.deepEqual(list.preview.map((f:any)=>f.path),['preview.pdf','preview.json']);
      const file=await visitor('/shared/file',{token:view.token,path:'img/圖.png'});assert.equal(await file.text(),'img/圖.png@frozen');assert.equal(file.headers.get('Cache-Control'),'no-store');
      assert.equal(await (await visitor('/shared/file',{token:view.token,path:'preview.pdf',preview:true})).text(),'preview.pdf@frozen');
      source.push(entry('added-later.txt','later'));
      assert.equal((await visitor('/shared/file',{token:view.token,path:'private-notes.txt'})).status,404);
      assert.equal((await visitor('/shared/file',{token:view.token,path:'added-later.txt'})).status,404);
      const mode=files[0].mode;files[0].mode='120000';
      assert.equal((await post('/share',{repo:'student/report',kind:'view'})).status,409);files[0].mode=mode;
      assert.equal((await post('/share',{repo:'student/report',kind:'view',commit:'older'})).status,409);
      previewSourceCommit='older';
      const withoutPdf=await (await post('/share',{repo:'student/report',kind:'view'})).json() as any;
      assert.deepEqual((await (await visitor('/shared/files',{token:withoutPdf.token})).json() as any).preview,[]);
      assert.equal((await visitor('/shared/file',{token:withoutPdf.token,path:'preview.pdf',preview:true})).status,404);
      previewSourceCommit=head;
      const shareKey=new Uint8Array(await crypto.subtle.digest('SHA-256',Buffer.concat([Buffer.from('aztex-share-v1:'),secret])));
      const oldLink=await new EncryptJWT({kind:'view',expires:Date.now()+60000}).setProtectedHeader({alg:'dir',enc:'A256GCM'}).setExpirationTime('1h').encrypt(shareKey);
      assert.equal((await visitor('/shared/files',{token:oldLink})).status,410);
      for(const path of ['.vocaldive/project.json','../secret','.github/workflows/a.yml',''])assert.ok((await visitor('/shared/file',{token:view.token,path})).status>=400,path);
      assert.equal((await visitor('/shared/file',{token:view.token,path:'other.txt',preview:true})).status,404);
      // Only a read-only pass for this one repository was used to show it.
      assert.ok(asked.filter(a=>a.path.includes('/git/blobs/')&&a.auth?.startsWith('Bearer app-')).every(a=>a.auth==='Bearer app-contents-read'));
      assert.deepEqual(asked.find(a=>a.body?.permissions?.contents)!.body.repository_ids,[42]);
      assert.equal((await post('/shared/join',{token:view.token})).status,403);
      const edit=await (await post('/share',{repo:'student/report',kind:'edit'})).json() as any;
      assert.equal((await visitor('/shared/join',{token:edit.token})).status,401);
      assert.deepEqual(await (await post('/shared/join',{token:edit.token})).json(),{repo:'student/report'});
      // Neither key opens the other's door.
      assert.equal((await mf.dispatchFetch('https://lab-api.vocaldive.com/me',{headers:{Origin:headers.Origin,Cookie:`__Host-aztex-login=${edit.token}`}})).status,401);
      assert.equal((await visitor('/shared',{token:cookie})).status,410);
      assert.equal((await visitor('/shared',{token:view.token.slice(0,-4)+'AAAA'})).status,410);assert.equal((await visitor('/shared',{})).status,400);
      marks.clear();
      for(const path of ['/shared','/shared/files','/shared/file'])assert.equal((await visitor(path,{token:view.token,path:'main.tex'})).status,410);
      assert.equal((await post('/shared/join',{token:edit.token})).status,410);
      assert.equal((await request('/shared',{method:'POST',body:JSON.stringify({token:view.token}),headers:{Origin:'https://evil.test'}})).status,403);
    });
    await t.test('requires private repository write permission for signaling',async()=>{
      canWrite=false;assert.equal((await request(`/signal/${id}?repo=student%2Freport`,{headers:{Upgrade:'websocket'}})).status,403);canWrite=true;
      assert.equal((await request(`/signal/00000000-0000-4000-8000-000000000099?repo=student%2Freport`,{headers:{Upgrade:'websocket'}})).status,403);
    });
    await t.test('relays only the authorized topic connection messages',async()=>{
      for(let i=0;i<2;i++){const response=await request(`/signal/${id}?repo=student%2Freport`,{headers:{Upgrade:'websocket'}});assert.equal(response.status,101);const ws=response.webSocket!;ws.accept();sockets.push(ws);}
      const [a,b]=sockets,topic=`${id}-yjs_metadata`;a.send(JSON.stringify({type:'subscribe',topics:[topic]}));b.send(JSON.stringify({type:'subscribe',topics:[topic]}));
      const received=new Promise<any>((resolve,reject)=>{const timeout=setTimeout(()=>reject(new Error('Signaling timeout')),3000);b.addEventListener('message',(event:any)=>{const m=JSON.parse(event.data);if(m.type==='publish'){clearTimeout(timeout);resolve(m);}});});
      a.send(JSON.stringify({type:'publish',topic,data:{type:'announce',from:'peer-a'}}));assert.equal((await received).data.from,'peer-a');
      // A Yjs binary update is not a supported signaling frame and never becomes report storage.
      a.send(new Uint8Array([0,1,2]));
    });
    await t.test('signed push webhook notifies browsers; unsigned payloads are rejected',async()=>{
      const response=await request(`/events/${id}?repo=student%2Freport`,{headers:{Upgrade:'websocket'}});const ws=response.webSocket!;ws.accept();sockets.push(ws);
      const body=JSON.stringify({repository:{id:42},after:'a'.repeat(40),ref:'refs/heads/main'});
      assert.equal((await request('/webhook',{method:'POST',body})).status,401);
      const received=new Promise<any>((resolve,reject)=>{const timeout=setTimeout(()=>reject(new Error('Push timeout')),3000);ws.addEventListener('message',(event:any)=>{const m=JSON.parse(event.data);if(m.type==='github-push'){clearTimeout(timeout);resolve(m);}});});
      const signature='sha256='+createHmac('sha256','webhook-secret').update(body).digest('hex');
      assert.equal((await request('/webhook',{method:'POST',body,headers:{'X-Hub-Signature-256':signature,'X-GitHub-Event':'push'}})).status,200);assert.equal((await received).after,'a'.repeat(40));
    });
  }finally{for(const ws of sockets)try{ws.close();}catch{}await mf.dispose();}
});
