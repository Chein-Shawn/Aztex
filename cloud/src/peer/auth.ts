import {EncryptJWT,jwtDecrypt} from 'jose';
import {cookie,HttpError,unbase64,type Login} from '../model';
import {gh,oauth} from '../github';
import type {PeerEnv} from './index';
const LOGIN='__Host-aztex-login',STATE='__Host-aztex-state';
const cookieValue=(name:string,value:string,age=7*86400)=>`${name}=${value}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${age}`;
const key=(env:PeerEnv)=>unbase64(env.SESSION_KEY);
async function seal(env:PeerEnv,value:object,expires:number){return new EncryptJWT({...value}).setProtectedHeader({alg:'dir',enc:'A256GCM'}).setExpirationTime(Math.floor(expires/1000)).encrypt(key(env));}
export async function readLogin(env:PeerEnv,request:Request):Promise<Login> {
  const value=cookie(request,LOGIN);if(!value)throw new HttpError(401,'Sign in to GitHub');
  try{return (await jwtDecrypt(value,key(env))).payload as unknown as Login;}catch{throw new HttpError(401,'Sign in to GitHub again');}
}
export async function refreshedLogin(env:PeerEnv,request:Request):Promise<{login:Login;setCookie?:string}> {
  const login=await readLogin(env,request);
  if(login.tokenExpires>Date.now()+60000)return {login};
  if(!login.refresh||login.refreshExpires<Date.now())throw new HttpError(401,'Sign in to GitHub again');
  const result=await oauth(env,{grant_type:'refresh_token',refresh_token:login.refresh});
  const next={...login,token:result.access_token,refresh:result.refresh_token,tokenExpires:Date.now()+result.expires_in*1000,refreshExpires:Date.now()+result.refresh_token_expires_in*1000};
  return {login:next,setCookie:cookieValue(LOGIN,await seal(env,next,next.expires))};
}
export async function begin(env:PeerEnv):Promise<Response> {
  const state=crypto.randomUUID()+crypto.randomUUID(),expires=Date.now()+600000;
  const url=new URL('https://github.com/login/oauth/authorize');url.searchParams.set('client_id',env.GITHUB_CLIENT_ID);url.searchParams.set('redirect_uri',`${env.API_ORIGIN}/auth/callback`);url.searchParams.set('state',state);
  return new Response(null,{status:302,headers:{Location:url.href,'Set-Cookie':cookieValue(STATE,await seal(env,{state},expires),600),'Cache-Control':'no-store'}});
}
export async function finish(env:PeerEnv,request:Request):Promise<Response> {
  const url=new URL(request.url),value=cookie(request,STATE);let expected;
  try{expected=(await jwtDecrypt(value||'',key(env))).payload.state;}catch{throw new HttpError(400,'Start GitHub sign-in again');}
  if(!expected||expected!==url.searchParams.get('state'))throw new HttpError(400,'Invalid sign-in state');
  const code=url.searchParams.get('code');if(!code||code.length>256)throw new HttpError(400,'Missing authorization code');
  const tokens=await oauth(env,{code,redirect_uri:`${env.API_ORIGIN}/auth/callback`}),user=await gh(tokens.access_token,'/user'),now=Date.now();
  const login:Login={id:String(user.id),login:user.login,token:tokens.access_token,refresh:tokens.refresh_token,tokenExpires:tokens.expires_in?now+tokens.expires_in*1000:now+7*86400000,refreshExpires:tokens.refresh_token_expires_in?now+tokens.refresh_token_expires_in*1000:now+7*86400000,expires:now+7*86400000};
  const destination=new URL(env.APP_PATH,env.APP_ORIGIN);destination.searchParams.set('auth','complete');
  const headers=new Headers({Location:destination.href,'Cache-Control':'no-store'});
  headers.append('Set-Cookie',cookieValue(LOGIN,await seal(env,login,login.expires)));headers.append('Set-Cookie',cookieValue(STATE,'',0));
  return new Response(null,{status:302,headers});
}
export const end=()=>new Response(JSON.stringify({ok:true}),{headers:{'Content-Type':'application/json','Cache-Control':'no-store','Set-Cookie':cookieValue(LOGIN,'',0)}});
