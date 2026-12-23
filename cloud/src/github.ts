import {SignJWT, importPKCS8} from 'jose';
import {HttpError, type Env, type Repo} from './model';

export async function gh<T=any>(token:string,path:string,init:RequestInit={}):Promise<T> {
  if (!path.startsWith('/') || path.startsWith('//')) throw new Error('Invalid GitHub API path');
  const response=await fetch(`https://api.github.com${path}`,{...init,headers:{'Authorization':`Bearer ${token}`,'Accept':'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'VocalDive-Lab','Content-Type':'application/json',...init.headers}});
  if(!response.ok) {
    const message=response.status===404?'Repository unavailable. Check membership and app installation.':response.status===403?'GitHub denied access or the API limit was reached.':`GitHub request failed (${response.status})`;
    throw new HttpError(response.status===401?401:response.status===404?404:response.status===409||response.status===422?409:502,message);
  }
  return (response.status===204?null:await response.json()) as T;
}
export async function checkRepo(token:string,fullName:string):Promise<Repo> {
  if(!/^[\w.-]+\/[\w.-]+$/.test(fullName)) throw new HttpError(400,'Invalid repository name');
  const repo=await gh<Repo>(token,`/repos/${fullName}`);
  if(!repo.private || !repo.permissions?.push) throw new HttpError(403,'A private repository with write access is required');
  return repo;
}
export async function installationToken(env:Pick<Env,'GITHUB_PRIVATE_KEY'|'GITHUB_APP_ID'>,installation:number,repositoryId?:number,permissions:Record<string,string>={metadata:'read'}):Promise<string> {
  const key=await importPKCS8(env.GITHUB_PRIVATE_KEY,'RS256');
  const jwt=await new SignJWT({}).setProtectedHeader({alg:'RS256'}).setIssuer(env.GITHUB_APP_ID).setIssuedAt(Math.floor(Date.now()/1000)-30).setExpirationTime('8m').sign(key);
  const result=await gh<{token:string}>(jwt,`/app/installations/${installation}/access_tokens`,{method:'POST',body:JSON.stringify(repositoryId?{repository_ids:[repositoryId],permissions}:{permissions:{contents:'write'}})});
  return result.token;
}
export async function installationFor(token:string,repoId:number):Promise<number> {
  // Enumerate only installations and repositories available to this user token.
  for(let page=1;page<=10;page++) {
    const {installations}=await gh(token,`/user/installations?per_page=100&page=${page}`);
    for(const installation of installations) {
      for(let rp=1;rp<=10;rp++) {
        const data=await gh(token,`/user/installations/${installation.id}/repositories?per_page=100&page=${rp}`);
        if(data.repositories.some((r:Repo)=>r.id===repoId)) return installation.id;
        if(data.repositories.length<100) break;
      }
    }
    if(installations.length<100) break;
  }
  throw new HttpError(403,'Install the VocalDive GitHub App on this repository first');
}
export async function head(token:string,repo:Repo):Promise<string|null> {
  try {const ref=await gh(token,`/repos/${repo.full_name}/git/ref/heads/${encodeURIComponent(repo.default_branch||'main')}`);return ref.object.sha;}
  catch(error) {if(error instanceof HttpError && (error.status===404||error.status===409))return null;throw error;}
}
export async function oauth(env:Pick<Env,'GITHUB_CLIENT_ID'|'GITHUB_CLIENT_SECRET'>,body:Record<string,string>):Promise<any> {
  const response=await fetch('https://github.com/login/oauth/access_token',{method:'POST',headers:{Accept:'application/json','Content-Type':'application/json'},body:JSON.stringify({client_id:env.GITHUB_CLIENT_ID,client_secret:env.GITHUB_CLIENT_SECRET,...body})});
  const data=await response.json() as any;
  if(!response.ok || !data.access_token) throw new HttpError(401,'GitHub authorization expired. Sign in again.');
  return data;
}
