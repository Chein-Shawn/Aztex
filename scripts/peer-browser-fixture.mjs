// Development-only loopback fixture. No GitHub account, credentials, or user files.
import http from 'node:http';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
const {WebSocketServer,WebSocket}=createRequire(new URL('../cloud/package.json',import.meta.url))('ws');
import * as Y from 'yjs';
const id='00000000-0000-4000-8000-00000000002a',docId='22222222-2222-4222-8222-222222222222';
const repo={id:42,full_name:'qa/report',private:true,default_branch:'main',permissions:{push:true}};
const blobs=new Map(),trees=new Map(),commits=new Map();let count=0,branch;
const next=()=> (++count).toString(16).padStart(40,'0');
const blob=bytes=>{const sha=createHash('sha1').update(bytes).digest('hex');blobs.set(sha,Buffer.from(bytes));return sha;};
const source=Buffer.from('\\documentclass{article}\n\\begin{document}\nPeer browser test.\n\\end{document}\n');
const text=new Y.Doc(),metadata=new Y.Doc();text.getText('codemirror').insert(0,source.toString());
metadata.getMap('data').set('documents',[{id:docId,name:'/main.tex',createdAt:1}]);metadata.getMap('data').set('currentDocId',docId);
metadata.getMap('data').set('projectMetadata',{name:'Browser collaboration QA',type:'latex',mainFile:'/main.tex',latexEngine:'busytex-xetex'});
const entry={path:'main.tex',sha:blob(source),size:source.length,sourceHash:createHash('sha256').update(source).digest('hex'),documentId:docId,lastModified:1};metadata.getMap('cloudFiles').set('main.tex',entry);
const states={yjs_metadata:blob(Y.encodeStateAsUpdate(metadata)),[`yjs_${docId}`]:blob(Y.encodeStateAsUpdate(text))};
const manifest={schema:2,savedAt:1,fingerprint:'initial',files:[entry],states};const tree=next();trees.set(tree,{'main.tex':entry.sha,'.vocaldive/project.json':blob(Buffer.from(JSON.stringify(manifest)))});branch=next();commits.set(branch,{tree,parent:null});
const server=http.createServer(async(req,res)=>{
  const origin=req.headers.origin;
  if(origin&&/^http:\/\/(127\.0\.0\.1|localhost):517[4-6]$/.test(origin)){res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Access-Control-Allow-Credentials','true');}
  res.setHeader('Access-Control-Allow-Headers','Content-Type,Authorization,X-GitHub-Api-Version');res.setHeader('Access-Control-Allow-Methods','GET,POST,PUT,PATCH,OPTIONS');res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');
  if(req.method==='OPTIONS'){res.writeHead(204).end();return;}
  try{
    const url=new URL(req.url,'http://127.0.0.1:9548'),path=url.pathname.replace(/^\/github/,'');let raw='';for await(const bytes of req)raw+=bytes;const body=raw?JSON.parse(raw):undefined;
    const out=(value,status=200)=>{res.writeHead(status).end(JSON.stringify(value));};
    if(path==='/health')return out({ok:true,configured:true,mode:'peer',storesReports:false,storesUsers:false});
    if(path==='/me')return out({id:'7',login:'qa-student',appSlug:'qa-only'});
    if(path==='/auth/token')return out({token:'qa-no-github-access',expires:Date.now()+3600000});
    if(path==='/user/repos')return out([repo]);
    if(path==='/repos/qa/report')return out(repo);
    const suffix=path.replace('/repos/qa/report','');
    if(suffix==='/git/ref/heads/main')return out({object:{sha:branch}});
    if(suffix.startsWith('/git/commits/')&&req.method==='GET'){const commit=commits.get(suffix.split('/')[3]);return out({tree:{sha:commit.tree},parents:[commit.parent]});}
    if(suffix.startsWith('/git/trees/')&&req.method==='GET'){const sha=suffix.split('/')[3],value=trees.get(commits.get(sha)?.tree||sha);return out({tree:Object.entries(value).map(([path,sha])=>({path,sha,type:'blob',mode:'100644'})),truncated:false});}
    if(suffix.startsWith('/git/blobs/')&&req.method==='GET'){const value=blobs.get(suffix.split('/')[3]);return out({content:value.toString('base64'),size:value.length,encoding:'base64'});}
    if(suffix==='/git/blobs')return out({sha:blob(Buffer.from(body.content,'base64'))});
    if(suffix==='/git/trees'){if(body.base_tree&&!trees.has(body.base_tree))return out({error:'base_tree must be a tree object'},422);const tree={...trees.get(body.base_tree)};for(const e of body.tree){if(e.sha===null)delete tree[e.path];else tree[e.path]=e.sha;}const sha=next();trees.set(sha,tree);return out({sha});}
    if(suffix==='/git/commits'){const sha=next();commits.set(sha,{tree:body.tree,parent:body.parents[0]});return out({sha});}
    if(suffix==='/git/refs/heads/main'&&req.method==='PATCH'){if(body.force||commits.get(body.sha)?.parent!==branch)return out({error:'Non-fast-forward'},422);branch=body.sha;for(const socket of wss.clients)if(socket.readyState===WebSocket.OPEN)socket.send(JSON.stringify({type:'github-push',after:branch,ref:'refs/heads/main'}));return out({object:{sha:branch}});}
    return out({error:'QA route not found'},404);
  }catch(error){res.writeHead(500).end(JSON.stringify({error:error.message}));}
});
const wss=new WebSocketServer({server});
wss.on('connection',(socket,request)=>{
  socket.topics=new Set();socket.kind=request.url.startsWith('/signal/')?'signal':'events';
  socket.send(JSON.stringify({type:'connected'}));
  socket.on('message',bytes=>{let m;try{m=JSON.parse(bytes.toString());}catch{return;}if(m.type==='ping'){socket.send('{"type":"pong"}');return;}if(m.type==='subscribe')for(const topic of m.topics||[])if(topic.startsWith(`${id}-`))socket.topics.add(topic);if(m.type==='publish'&&socket.topics.has(m.topic))for(const other of wss.clients)if(other!==socket&&other.readyState===WebSocket.OPEN&&other.topics.has(m.topic))other.send(JSON.stringify(m));});
});
server.listen(9548,'127.0.0.1',()=>console.log('Synthetic peer QA ready on loopback port 9548. No real account connected.'));
process.on('SIGINT',()=>{for(const socket of wss.clients)socket.terminate();server.close(()=>process.exit());});
