import {github} from './githubClient';
import {CloudError,cloudRuntime} from './cloudRuntime';
export interface WorkspaceRepository {id:number;name?:string;full_name:string;description?:string|null;private:boolean;archived?:boolean;disabled?:boolean;pushed_at?:string;updated_at?:string;permissions?:{push?:boolean;admin?:boolean};owner?:{login:string};}
export interface RepositoryCatalog {repositories:WorkspaceRepository[];installationCount:number;}
export interface RepositoryCapabilities {canCreate:boolean;owner:string;}
export async function repositoryCapabilities(slug:string):Promise<RepositoryCapabilities>{
  const app=await github(`/apps/${encodeURIComponent(slug)}`);
  return {canCreate:app.permissions?.repository_creation==='write'||app.permissions?.administration==='write',owner:app.owner?.login||''};
}
export async function listSelectableRepositories():Promise<WorkspaceRepository[]>{
  const result:WorkspaceRepository[]=[];
  for(let page=1;page<=10;page++){
    const repos=await github(`/user/repos?per_page=100&page=${page}&sort=updated&affiliation=owner,collaborator,organization_member`);
    result.push(...repos.filter((r:WorkspaceRepository)=>r.private&&r.permissions?.push&&!r.archived&&!r.disabled));if(repos.length<100)break;
  }
  return result;
}
export const reportTitle=(repo:WorkspaceRepository)=>repo.description?.startsWith('[Aztex] ')?repo.description.slice(8):repo.name||repo.full_name.split('/')[1];
export async function listReportRepositories():Promise<RepositoryCatalog>{
  const repositories=new Map<number,WorkspaceRepository>();let installationCount=0;
  for(let page=1;page<=10;page++){
    const result=await github(`/user/installations?per_page=100&page=${page}`);installationCount+=result.installations.length;
    for(const installation of result.installations){for(let rp=1;rp<=10;rp++){
      const result=await github(`/user/installations/${installation.id}/repositories?per_page=100&page=${rp}`);
      for(const repo of result.repositories)if(repo.private&&repo.permissions?.push&&!repo.archived&&!repo.disabled)repositories.set(repo.id,repo);
      if(result.repositories.length<100)break;
    }}
    if(result.installations.length<100)break;
  }
  return {repositories:[...repositories.values()].sort((a,b)=>(b.pushed_at||b.updated_at||'').localeCompare(a.pushed_at||a.updated_at||'')),installationCount};
}
export async function createReportRepository(title:string,creationId?:string):Promise<WorkspaceRepository>{
  const cleaned=title.trim();if(!cleaned||cleaned.length>100)throw new Error('Use a report name between 1 and 100 characters.');
  const slug=cleaned.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,45)||'report';
  const name=`aztex-${slug}-${(creationId||crypto.randomUUID()).slice(0,8)}`;
  try{
    const repo=await github<WorkspaceRepository>('/user/repos',{name,description:`[Aztex] ${cleaned}`,private:true,auto_init:false,has_issues:false,has_wiki:false,has_projects:false});
    if(!repo.private)throw new Error('GitHub did not create a private repository. The report was not uploaded.');
    return repo;
  }catch(error){
    if(creationId&&error instanceof CloudError&&error.status===422&&cloudRuntime.user){const repo=await github<WorkspaceRepository>(`/repos/${cloudRuntime.user.login}/${name}`);if(repo.private&&repo.description===`[Aztex] ${cleaned}`&&repo.permissions?.push)return repo;}
    if(error instanceof CloudError&&error.status===403)throw new CloudError(403,'Repository creation was denied. Check app creation permission and GitHub API quota.');throw error;}
}
