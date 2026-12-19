import {EncryptJWT, jwtDecrypt} from 'jose';
import {cookie, HttpError, json, unbase64, type Env, type Login} from './model';
import {gh, oauth} from './github';

const SESSION='__Host-vocaldive_session';
const STATE='__Host-vocaldive_oauth';
const WEEK=7*86400;
export const authStore=(env:Env)=>env.AUTH.get(env.AUTH.idFromName('auth-v1'));
export async function store(env:Env,method:string,key:string,value?:unknown):Promise<any> {
  const response=await authStore(env).fetch(`https://internal/${encodeURIComponent(key)}`,{method,body:value===undefined?undefined:JSON.stringify(value)});
  if(!response.ok)throw new HttpError(401,'Sign in to GitHub again');
  return response.json();
}
const sessionCookie=(value:string,maxAge=WEEK)=>`${SESSION}=${value}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAge}`;
export async function session(env:Env,request:Request):Promise<{key:string;login:Login}> {
  const key=cookie(request,SESSION);
  if(!key || !/^[0-9a-f-]{72}$/.test(key)) throw new HttpError(401,'Sign in to GitHub');
  const login=await store(env,'GET',`session:${key}`) as Login;
  if(login.expires<Date.now())throw new HttpError(401,'Sign in to GitHub again');
  return {key,login};
}
export async function startLogin(env:Env):Promise<Response> {
  const state=crypto.randomUUID()+crypto.randomUUID();
  await store(env,'PUT',`oauth:${state}`,{expires:Date.now()+10*60000});
  const url=new URL('https://github.com/login/oauth/authorize');
  url.searchParams.set('client_id',env.GITHUB_CLIENT_ID);
  url.searchParams.set('redirect_uri',`${env.API_ORIGIN}/auth/callback`);
  url.searchParams.set('state',state);
  return new Response(null,{status:302,headers:{Location:url.href,'Set-Cookie':`${STATE}=${state}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=600`,'Cache-Control':'no-store'}});
}
export async function callback(env:Env,request:Request):Promise<Response> {
  const url=new URL(request.url),state=url.searchParams.get('state');
  if(!state || !/^[0-9a-f-]{72}$/.test(state) || cookie(request,STATE)!==state) throw new HttpError(400,'Invalid sign-in state. Start sign-in again.');
  await store(env,'POST',`oauth:${state}`); // Atomic, single-use consume.
  const code=url.searchParams.get('code');
  if(!code || code.length>256)throw new HttpError(400,'Missing authorization code');
  const tokens=await oauth(env,{code,redirect_uri:`${env.API_ORIGIN}/auth/callback`});
  const user=await gh(tokens.access_token,'/user');
  const key=crypto.randomUUID()+crypto.randomUUID();
  const now=Date.now();
  await store(env,'PUT',`session:${key}`,{id:String(user.id),login:user.login,token:tokens.access_token,refresh:tokens.refresh_token,tokenExpires:tokens.expires_in?now+tokens.expires_in*1000:now+WEEK*1000,refreshExpires:tokens.refresh_token_expires_in?now+tokens.refresh_token_expires_in*1000:now+WEEK*1000,expires:now+WEEK*1000});
  const headers=new Headers({Location:`${env.APP_ORIGIN}${env.APP_PATH}`,'Cache-Control':'no-store'});
  headers.append('Set-Cookie',sessionCookie(key));
  headers.append('Set-Cookie',`${STATE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`);
  return new Response(null,{status:302,headers});
}
export async function logout(env:Env,request:Request):Promise<Response> {
  const key=cookie(request,SESSION);
  if(key && /^[0-9a-f-]{72}$/.test(key))await store(env,'DELETE',`session:${key}`);
  return json({ok:true},200,{'Set-Cookie':sessionCookie('',0)});
}

export class AuthStore {
  constructor(private ctx:DurableObjectState,private env:Env) {}
  async fetch(request:Request):Promise<Response> {
    const key=decodeURIComponent(new URL(request.url).pathname.slice(1));
    const encryptionKey=unbase64(this.env.SESSION_KEY||'');
    if(encryptionKey.length!==32)return json({error:'Authentication is not configured'},503);
    if(request.method==='PUT') {
      const value=await request.json() as any;
      const sealed=await new EncryptJWT(value).setProtectedHeader({alg:'dir',enc:'A256GCM'}).setExpirationTime(Math.floor(value.expires/1000)).encrypt(encryptionKey);
      await this.ctx.storage.put(key,sealed);
      if(!await this.ctx.storage.getAlarm())await this.ctx.storage.setAlarm(Date.now()+86400000);
      return json({ok:true});
    }
    if(request.method==='DELETE'){await this.ctx.storage.delete(key);return json({ok:true});}
    if(request.method==='POST')return this.ctx.blockConcurrencyWhile(async()=>{
      const sealed=await this.ctx.storage.get<string>(key);
      if(!sealed)return json({error:'Sign-in state expired or already used'},401);
      try{await jwtDecrypt(sealed,encryptionKey);}catch{return json({error:'Sign-in state expired'},401);}
      await this.ctx.storage.delete(key);return json({ok:true});
    });
    const sealed=await this.ctx.storage.get<string>(key);
    if(!sealed)return json({error:'Session expired'},401);
    let value:any;
    try {value=(await jwtDecrypt(sealed,encryptionKey)).payload;}catch {await this.ctx.storage.delete(key);return json({error:'Session expired'},401);}
    if(key.startsWith('session:') && value.tokenExpires<Date.now()+60000) {
      if(!value.refresh || value.refreshExpires<Date.now())return json({error:'Sign in again'},401);
      // Serialize refresh-token rotation to avoid two concurrent refreshes.
      return this.ctx.blockConcurrencyWhile(async()=>{
        const latest=await this.ctx.storage.get<string>(key);
        if(!latest)return json({error:'Session expired'},401);
        const current=(await jwtDecrypt(latest,encryptionKey)).payload as any;
        if(current.tokenExpires>=Date.now()+60000)return json(current);
        const tokens=await oauth(this.env,{grant_type:'refresh_token',refresh_token:current.refresh});
        const next={...current,token:tokens.access_token,refresh:tokens.refresh_token,tokenExpires:Date.now()+tokens.expires_in*1000,refreshExpires:Date.now()+tokens.refresh_token_expires_in*1000};
        const nextSeal=await new EncryptJWT(next).setProtectedHeader({alg:'dir',enc:'A256GCM'}).setExpirationTime(Math.floor(next.expires/1000)).encrypt(encryptionKey);
        await this.ctx.storage.put(key,nextSeal);return json(next);
      });
    }
    return json(value);
  }
  async alarm():Promise<void> {
    const entries=await this.ctx.storage.list<string>();
    const encryptionKey=unbase64(this.env.SESSION_KEY);
    for(const [key,sealed] of entries)try{await jwtDecrypt(sealed,encryptionKey);}catch{await this.ctx.storage.delete(key);}
    if(entries.size)await this.ctx.storage.setAlarm(Date.now()+86400000);
  }
}
