import {github,bytes64} from './githubClient';
import {CloudError} from './cloudRuntime';
import {createReportRepository} from './repositoryService';
import {isReportPath} from './gitProtocol';
export interface ReportVersion {sha:string;message:string;author:string;date:string;url:string;}
export async function reportVersions(repository:string,page=1):Promise<ReportVersion[]>{
  const commits=await github(`/repos/${repository}/commits?per_page=20&page=${page}`);
  return commits.map((entry:any)=>({sha:entry.sha,message:entry.commit.message,author:entry.author?.login||entry.commit.author?.name||'GitHub',date:entry.commit.author?.date||entry.commit.committer?.date,url:entry.html_url}));
}
export async function copyReportVersion(title:string,creationId:string,files:{path:string;content:Uint8Array}[],onProgress?:(done:number,total:number)=>void){
  if(!files.length||files.length>500||new Set(files.map(f=>f.path)).size!==files.length||files.some(f=>!isReportPath(f.path)||f.content.length>25*1048576)||files.reduce((sum,f)=>sum+f.content.length,0)>100*1048576)throw new Error('Invalid report files for version copy.');
  const repository=await createReportRepository(title,creationId),base=`/repos/${repository.full_name}`;
  const repo=await github(base),branch=encodeURIComponent(repo.default_branch||'main');
  let parent:string|undefined;try{parent=(await github(`${base}/git/ref/heads/${branch}`)).object.sha;}catch(error){if(!(error instanceof CloudError)||![404,409].includes(error.status))throw error;}
  if(!parent){const initial=await github(`${base}/contents/.vocaldive/README.md`,{message:'Aztex: initialize copied report',content:btoa('Private Aztex report copy.\n')},'PUT');parent=initial.commit.sha;}
  const tree:{path:string;mode:string;type:string;sha:string}[]=[];let done=0;
  for(const file of files){const blob=await github(`${base}/git/blobs`,{content:bytes64(file.content),encoding:'base64'});tree.push({path:file.path,mode:'100644',type:'blob',sha:blob.sha});onProgress?.(++done,files.length);}
  if(parent){
    const current=await github(`${base}/git/trees/${parent}?recursive=1`);
    if(current.truncated)throw new Error('The copied repository changed. Create a new copy instead.');
    const reportFiles=current.tree.filter((entry:any)=>isReportPath(entry.path));
    if(reportFiles.length){
      if(reportFiles.length===tree.length&&reportFiles.every((entry:any)=>entry.type==='blob'&&tree.some(file=>file.path===entry.path&&file.sha===entry.sha)))return repository;
      throw new Error('The copied repository changed. Create a new copy instead.');
    }
  }
  const commit=await github(`${base}/git/commits/${parent}`),createdTree=await github(`${base}/git/trees`,{base_tree:commit.tree.sha,tree});
  const snapshot=await github(`${base}/git/commits`,{message:'Aztex: copy selected report version',tree:createdTree.sha,parents:[parent]});
  await github(`${base}/git/refs/heads/${branch}`,{sha:snapshot.sha,force:false},'PATCH');
  return repository;
}
