import {AuthStore,callback,logout,session,startLogin,store} from './auth';
import {checkRepo,gh,installationFor} from './github';
import {HttpError,json,projectId,type Env,type Repo} from './model';
import {ReportRoom} from './room';
export {AuthStore,ReportRoom};

const room=(env:Env,id:string)=>env.REPORTS.get(env.REPORTS.idFromName(id));
export async function verifyWebhook(secret:string,body:ArrayBuffer,signature:string|null):Promise<boolean> {
  if(!secret || !signature || !/^sha256=[a-f0-9]{64}$/.test(signature))return false;
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
  const bytes=Uint8Array.from(signature.slice(7).match(/../g)!,s=>parseInt(s,16));
  return crypto.subtle.verify('HMAC',key,bytes,body);
}
export default {
  async fetch(request:Request,env:Env):Promise<Response> {
    const origin=request.headers.get('Origin');
    const url=new URL(request.url),path=url.pathname;
    const allowed=origin===env.APP_ORIGIN;
    const cors=allowed?{'Access-Control-Allow-Origin':env.APP_ORIGIN,'Access-Control-Allow-Credentials':'true','Vary':'Origin'}:{};
    function wrap(response:Response):Response {
      if(response.status===101)return response;
      const headers=new Headers(response.headers);
      for(const [k,v]of Object.entries(cors))headers.set(k,v);
      headers.set('X-Content-Type-Options','nosniff');headers.set('Referrer-Policy','no-referrer');
      return new Response(response.body,{status:response.status,headers});
    }
    try {
      if(request.method==='OPTIONS') {
        if(!allowed)throw new HttpError(403,'Origin not allowed');
        return wrap(new Response(null,{status:204,headers:{'Access-Control-Allow-Methods':'GET,POST,PUT,DELETE,OPTIONS','Access-Control-Allow-Headers':'Content-Type,If-Match,X-File-Meta','Access-Control-Max-Age':'600'}}));
      }
      if(path==='/health')return wrap(json({ok:true,configured:Boolean(env.GITHUB_CLIENT_ID&&env.GITHUB_PRIVATE_KEY&&env.SESSION_KEY),appSlug:env.GITHUB_APP_SLUG||null,version:1}));
      if(path==='/webhook' && request.method==='POST') {
        const body=await request.arrayBuffer();
        if(body.byteLength>2*1024*1024)throw new HttpError(413,'Webhook too large');
        if(!await verifyWebhook(env.GITHUB_WEBHOOK_SECRET,body,request.headers.get('X-Hub-Signature-256')))throw new HttpError(401,'Invalid webhook signature');
        const event=request.headers.get('X-GitHub-Event'),data=JSON.parse(new TextDecoder().decode(body));
        if(event==='push' && data.repository?.id) {
          await room(env,projectId(data.repository.id)).fetch('https://internal/external',{method:'POST',body:JSON.stringify({after:data.after,ref:data.ref})});
        }
        return json({ok:true});
      }
      if(!env.GITHUB_CLIENT_ID || !env.SESSION_KEY)throw new HttpError(503,'GitHub sign-in is not configured yet');
      if(path==='/auth/start' && request.method==='GET')return startLogin(env);
      if(path==='/auth/callback' && request.method==='GET')return callback(env,request);
      // Cookies alone never authorize cross-site writes or cross-site WebSockets.
      if((request.method!=='GET'||request.headers.get('Upgrade')==='websocket') && !allowed)throw new HttpError(403,'Origin not allowed');
      if(origin && !allowed)throw new HttpError(403,'Origin not allowed');
      if(path==='/auth/logout' && request.method==='POST')return wrap(await logout(env,request));
      const {key,login}=await session(env,request);
      if(path==='/me')return wrap(json({id:login.id,login:login.login,appSlug:env.GITHUB_APP_SLUG}));
      if(path==='/repositories' && request.method==='GET') {
        const repos:Repo[]=[];
        const installations=await gh(login.token,'/user/installations?per_page=100');
        for(const installation of installations.installations) {
          for(let page=1;page<=10;page++) {
            const result=await gh(login.token,`/user/installations/${installation.id}/repositories?per_page=100&page=${page}`);
            repos.push(...result.repositories.filter((r:Repo)=>r.private&&r.permissions?.push));
            if(result.repositories.length<100)break;
          }
        }
        return wrap(json({repositories:repos.map(r=>({id:r.id,full_name:r.full_name,private:true,default_branch:r.default_branch}))}));
      }
      if(path==='/projects/open' && request.method==='POST') {
        const {fullName}=await request.json() as {fullName:string};
        const repo=await checkRepo(login.token,fullName);
        const installation=await installationFor(login.token,repo.id);
        const id=projectId(repo.id);
        const response=await room(env,id).fetch('https://internal/open',{method:'POST',body:JSON.stringify({id,repo,installation})});
        return wrap(response);
      }
      // Inviting and accepting happen inside Aztex; neither touches report state,
      // so neither goes through the report room.
      const invite=path.match(/^\/projects\/([0-9a-f-]{36})\/invite$/);
      if(invite && request.method==='POST') {
        const {login:username}=await request.json() as {login?:string};
        if(!/^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/.test(username||''))throw new HttpError(400,'Enter a GitHub username');
        const roomInfo=await room(env,invite[1]).fetch('https://internal/info');
        if(!roomInfo.ok)throw new HttpError(404,'Open the report from its repository first');
        const {repo}=await roomInfo.json() as {repo:Repo};
        const current=await checkRepo(login.token,repo.full_name);
        if(!current.permissions?.admin)throw new HttpError(403,'Only the report owner can invite collaborators');
        // 201 returns the invitation; 204 means they already have access.
        const result=await gh(login.token,`/repos/${repo.full_name}/collaborators/${encodeURIComponent(username!)}`,{method:'PUT',body:JSON.stringify({permission:'push'})});
        return wrap(json({state:result?'invited':'member',login:username,repo:repo.full_name}));
      }
      if(path==='/invitations' && request.method==='GET') {
        const pending=await gh<any[]>(login.token,'/user/repository_invitations?per_page=100');
        return wrap(json({invitations:(pending||[]).map(entry=>({id:entry.id,full_name:entry.repository?.full_name,inviter:entry.inviter?.login}))}));
      }
      const accept=path.match(/^\/invitations\/(\d{1,20})$/);
      if(accept && request.method==='POST') {
        await gh(login.token,`/user/repository_invitations/${accept[1]}`,{method:'PATCH'});
        return wrap(json({ok:true}));
      }
      const match=path.match(/^\/(projects|ws|events)\/([0-9a-f-]{36})(.*)$/);
      if(!match)throw new HttpError(404,'Not found');
      const [,kind,id,rest]=match;
      const info=await room(env,id).fetch('https://internal/info');
      if(!info.ok)throw new HttpError(404,'Open the report from its repository first');
      const config=await info.json() as {repo:Repo};
      await checkRepo(login.token,config.repo.full_name);
      const headers=new Headers(request.headers);
      // Strip public caller-controlled authorization context; attach verified context.
      headers.set('X-User-Session',key);headers.set('X-GitHub-User',login.id);
      headers.set('X-GitHub-Login',login.login);
      const target=kind==='ws'?`/ws${rest}`:kind==='events'?'/events':rest||'/status';
      const publicPath=/^\/(status|initialize|ready|states|backup|review|resolve|link|patch|recoveries|recovery\/[0-9a-f-]{36}|files(?:\/.*)?|state\/[a-zA-Z0-9_-]+)$/.test(target);
      if(kind==='projects'&&!publicPath)throw new HttpError(404,'Not found');
      if(kind==='events'&&rest!=='')throw new HttpError(404,'Not found');
      if(kind==='ws'&&!/^\/ws\/[a-zA-Z0-9_-]+$/.test(target))throw new HttpError(404,'Not found');
      const forwarded=new Request(`https://internal${target}`,{method:request.method,headers,body:['GET','HEAD'].includes(request.method)?undefined:request.body});
      return wrap(await room(env,id).fetch(forwarded));
    } catch(error) {
      const status=error instanceof HttpError?error.status:500;
      // Never return upstream bodies, credentials or stack traces to a browser.
      return wrap(json({error:error instanceof HttpError?error.message:'The service could not complete this request'},status));
    }
  }
} satisfies ExportedHandler<Env>;
