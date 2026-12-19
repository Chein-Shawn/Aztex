// Default resource-light deployment: no report database and no user database.
import {begin,end,finish,refreshedLogin,readLogin} from './auth';
import {checkRepo,installationFor} from '../github';
import {HttpError,json,projectId,type Env} from '../model';
import {SignalHub} from './signal';
export {SignalHub};
export interface PeerEnv extends Omit<Env,'AUTH'|'REPORTS'>{SIGNALS:DurableObjectNamespace;}
const hub=(env:PeerEnv,id:string)=>env.SIGNALS.get(env.SIGNALS.idFromName(id));
async function signature(secret:string,bytes:ArrayBuffer,header:string|null):Promise<boolean> {
  if(!secret||!header||!/^sha256=[a-f0-9]{64}$/.test(header))return false;
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
  return crypto.subtle.verify('HMAC',key,Uint8Array.from(header.slice(7).match(/../g)!,s=>parseInt(s,16)),bytes);
}
export default {
  async fetch(request:Request,env:PeerEnv):Promise<Response> {
    const path=new URL(request.url).pathname,origin=request.headers.get('Origin'),allowed=origin===env.APP_ORIGIN;
    const wrap=(response:Response)=>{
      if(response.status===101)return response;
      const headers=new Headers(response.headers);headers.set('Cache-Control','no-store');headers.set('X-Content-Type-Options','nosniff');headers.set('Referrer-Policy','no-referrer');
      if(allowed){headers.set('Access-Control-Allow-Origin',env.APP_ORIGIN);headers.set('Access-Control-Allow-Credentials','true');headers.set('Vary','Origin');}
      return new Response(response.body,{status:response.status,headers});
    };
    try {
      if(path==='/health')return wrap(json({ok:true,configured:Boolean(env.GITHUB_CLIENT_ID&&env.SESSION_KEY&&env.GITHUB_PRIVATE_KEY),appSlug:env.GITHUB_APP_SLUG||null,mode:'peer',storesReports:false,storesUsers:false}));
      if(request.method==='OPTIONS') {
        if(!allowed)throw new HttpError(403,'Origin not allowed');
        return wrap(new Response(null,{status:204,headers:{'Access-Control-Allow-Methods':'GET,POST,OPTIONS','Access-Control-Allow-Headers':'Content-Type','Access-Control-Max-Age':'600'}}));
      }
      if(path==='/webhook'&&request.method==='POST') {
        const bytes=await request.arrayBuffer();if(bytes.byteLength>2*1024*1024)throw new HttpError(413,'Webhook too large');
        if(!await signature(env.GITHUB_WEBHOOK_SECRET,bytes,request.headers.get('X-Hub-Signature-256')))throw new HttpError(401,'Invalid webhook');
        const event=request.headers.get('X-GitHub-Event'),body=JSON.parse(new TextDecoder().decode(bytes));
        if(event==='push'&&body.repository?.id)await hub(env,projectId(body.repository.id)).fetch('https://internal/notify',{method:'POST',body:JSON.stringify({type:'github-push',after:body.after,ref:body.ref})});
        return json({ok:true});
      }
      if(!env.GITHUB_CLIENT_ID||!env.SESSION_KEY)throw new HttpError(503,'GitHub sign-in is not configured yet');
      if(path==='/auth/start')return await begin(env);
      if(path==='/auth/callback')return await finish(env,request);
      if(!allowed)throw new HttpError(403,'Origin not allowed');
      if(path==='/auth/logout'&&request.method==='POST')return wrap(end());
      // Refresh only over HTTP so rotated refresh-token cookies reach the browser.
      const {login,setCookie}=(path==='/me'||path==='/auth/token')?await refreshedLogin(env,request):{login:await readLogin(env,request),setCookie:undefined};
      if(path==='/me')return wrap(json({id:login.id,login:login.login,appSlug:env.GITHUB_APP_SLUG},200,setCookie?{'Set-Cookie':setCookie}:{}));
      if(path==='/auth/token'&&request.method==='POST')return wrap(json({token:login.token,expires:login.tokenExpires},200,setCookie?{'Set-Cookie':setCookie}:{}));
      const match=path.match(/^\/(signal|events)\/([0-9a-f-]{36})$/);
      if(!match)throw new HttpError(404,'Not found');
      if(request.headers.get('Upgrade')!=='websocket')throw new HttpError(426,'WebSocket required');
      const repo=await checkRepo(login.token,new URL(request.url).searchParams.get('repo')||'');
      if(projectId(repo.id)!==match[2])throw new HttpError(403,'Repository mismatch');
      const installation=await installationFor(login.token,repo.id);
      const headers=new Headers({Upgrade:'websocket','X-Connection':JSON.stringify({id:match[2],repo:{id:repo.id,full_name:repo.full_name,branch:repo.default_branch},installation,user:{id:login.id,login:login.login},kind:match[1]})});
      return hub(env,match[2]).fetch(new Request('https://internal/connect',{headers}));
    }catch(error){return wrap(json({error:error instanceof HttpError?error.message:'Connection service request failed'},error instanceof HttpError?error.status:500));}
  }
} satisfies ExportedHandler<PeerEnv>;
