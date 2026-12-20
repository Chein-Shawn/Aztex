import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {randomBytes,generateKeyPairSync,createHmac} from 'node:crypto';
import {EncryptJWT} from 'jose';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';

test('thin service authenticates peers and forwards notifications without a report/user database',async t=>{
  const secret=randomBytes(32),repo={id:42,full_name:'student/report',private:true,default_branch:'main',permissions:{push:true}};
  let canWrite=true,isAdmin=true;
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
