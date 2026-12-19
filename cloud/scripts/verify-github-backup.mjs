// Explicit live protocol verification, confined to the owner's private example report.
// Never run automatically in CI. Secrets remain in the ignored local settings file.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseArgs} from 'node:util';
import {randomUUID} from 'node:crypto';
import {SignJWT,importPKCS8} from 'jose';
import * as Y from 'yjs';

const {values}=parseArgs({options:{repo:{type:'string'},installation:{type:'string'}}});
assert.equal(values.repo,'Chein-Shawn/aztex-report-demo','Verification is confined to the private example repository.');
assert.match(values.installation||'',/^\d+$/);
const settings=JSON.parse(readFileSync(new URL('../app.secrets.json',import.meta.url),'utf8'));
async function request(token,path,body,method=body===undefined?'GET':'POST'){
  const result=await fetch(`https://api.github.com${path}`,{method,headers:{Authorization:`Bearer ${token}`,Accept:'application/vnd.github+json','User-Agent':'Aztex-Protocol-Verification','X-GitHub-Api-Version':'2022-11-28',...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});
  if(!result.ok){const error=new Error(`GitHub protocol request failed (${result.status})`);error.status=result.status;throw error;}
  return result.status===204?null:result.json();
}
const key=await importPKCS8(settings.GITHUB_PRIVATE_KEY,'RS256');
const jwt=await new SignJWT({}).setProtectedHeader({alg:'RS256'}).setIssuer(settings.GITHUB_APP_ID).setIssuedAt(Math.floor(Date.now()/1000)-30).setExpirationTime('5m').sign(key);
const access=await request(jwt,`/app/installations/${values.installation}/access_tokens`,{repositories:[values.repo.split('/')[1]],permissions:{contents:'write',metadata:'read'}});
const token=access.token,base=`/repos/${values.repo}`,branch=`aztex-validation/${new Date().toISOString().slice(0,10)}-${randomUUID().slice(0,8)}`;
const document=new Y.Doc();
try{
  const repository=await request(token,base);assert.equal(repository.private,true);
  const original=(await request(token,`${base}/git/ref/heads/${repository.default_branch}`)).object.sha;
  await request(token,`${base}/git/refs`,{ref:`refs/heads/${branch}`,sha:original});
  const branchPath=`${base}/git/refs/heads/${branch}`;
  const content=(text)=>Buffer.from(text).toString('base64');
  async function snapshot(parent,text){
    document.transact(()=>{const value=document.getText('codemirror');value.delete(0,value.length);value.insert(0,text);});
    const source=await request(token,`${base}/git/blobs`,{encoding:'base64',content:content(text)});
    const recovery=await request(token,`${base}/git/blobs`,{encoding:'base64',content:Buffer.from(Y.encodeStateAsUpdate(document)).toString('base64')});
    const previous=await request(token,`${base}/git/commits/${parent}`);
    const tree=await request(token,`${base}/git/trees`,{base_tree:previous.tree.sha,tree:[{path:'verification.tex',mode:'100644',type:'blob',sha:source.sha},{path:'.vocaldive/verification.bin',mode:'100644',type:'blob',sha:recovery.sha}]});
    const commit=await request(token,`${base}/git/commits`,{message:'Aztex: verify source and recovery backup',tree:tree.sha,parents:[parent]});
    return {commit:commit.sha,recovery:recovery.sha,source:source.sha};
  }
  const first=await snapshot(original,'\\documentclass{article}\n\\begin{document}\nAztex verification.\n\\end{document}\n');
  await request(token,branchPath,{sha:first.commit,force:false},'PATCH');
  const latestText='\\documentclass{article}\n\\begin{document}\nAztex latest verification.\n\\end{document}\n';
  const latest=await snapshot(first.commit,latestText);
  await request(token,branchPath,{sha:latest.commit,force:false},'PATCH');
  const stale=await snapshot(first.commit,'Stale version that must never replace the latest commit.');
  let rejected=false;
  try{await request(token,branchPath,{sha:stale.commit,force:false},'PATCH');}catch(error){assert.equal(error.status,422);rejected=true;}
  assert.equal(rejected,true,'A divergent stale commit must be rejected.');
  assert.equal((await request(token,`${base}/git/ref/heads/${branch}`)).object.sha,latest.commit);
  assert.equal((await request(token,`${base}/git/ref/heads/${repository.default_branch}`)).object.sha,original,'Default report branch must remain unchanged.');
  const saved=await request(token,`${base}/git/blobs/${latest.source}`);
  assert.equal(Buffer.from(saved.content,'base64').toString(),latestText);
  const update=await request(token,`${base}/git/blobs/${latest.recovery}`),restored=new Y.Doc();
  try{Y.applyUpdate(restored,Buffer.from(update.content,'base64'));assert.equal(restored.getText('codemirror').toString(),latestText);}finally{restored.destroy();}
  console.log(JSON.stringify({repository:values.repo,private:true,branch,sourceRoundtrip:true,yjsRecoveryRoundtrip:true,staleWriteRejected:true,defaultBranchUnchanged:true,commit:latest.commit},null,2));
}finally{
  document.destroy();
  await request(token,'/installation/token',undefined,'DELETE');
}
