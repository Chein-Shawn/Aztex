// Serves the real production bundle with a pretend sign-in service and a pretend GitHub,
// kept in memory, so opening, cancelling and interrupted setups can be tried by hand.
// Nothing leaves this computer. Usage: node scripts/dev/mock-github.mjs [port]
//   UI_LANGUAGE=en              start in this language
//   OWNER=name                  whose reports these are
//   GET /control?delay=800      slow every GitHub answer down (milliseconds)
//   GET /control?fail=blobs     answer 500 for paths containing the text; empty to stop
//   GET /control?signedIn=0     sign out behind the page's back
//   A browser whose user agent contains AztexUser/<name> is signed in as that person,
//   and people who open the same report edit it together over a local connection.
//   GET /control                requests since the last look, and what each repository holds
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
const root=path.resolve(import.meta.dirname,'../../dist'),port=Number(process.argv[2]||4190),origin=`http://localhost:${port}`;
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.wasm':'application/wasm','.svg':'image/svg+xml','.png':'image/png','.pdf':'application/pdf'};
const OWNER=process.env.OWNER||'tester';
const control={delay:60,fail:'',signedIn:true};let log=[];
const peers=new Set(),objects=new Map(),repos=new Map();let serial=41;
const put=(type,value)=>{const body=type==='blob'?value:Buffer.from(JSON.stringify(value)+(type==='commit'?Math.random():''));const sha=createHash('sha1').update(`${type} ${body.length}\0`).update(body).digest('hex');objects.set(sha,{type,value});return sha;};
const stop=(status,message)=>{throw Object.assign(new Error(message),{status});};
const treeOf=sha=>{const found=objects.get(sha)||stop(404,'Not Found');return found.type==='commit'?objects.get(found.value.tree).value:found.value;};
const commit=(repo,tree,parents=repo.refs.main?[repo.refs.main]:[])=>put('commit',{tree:put('tree',tree),parents,message:'',date:new Date().toISOString()});
const show=repo=>({id:repo.id,name:repo.name,full_name:`${OWNER}/${repo.name}`,description:repo.description,private:true,default_branch:'main',permissions:{push:true,admin:true},owner:{login:OWNER},pushed_at:repo.pushed,updated_at:repo.pushed});
function api(method,url,body,raw){
  const route=url.pathname;
  if(route.startsWith('/apps/'))return {permissions:{administration:'write'},owner:{login:OWNER}};
  if(route==='/user/installations')return {installations:[{id:1}]};
  if(route==='/user/installations/1/repositories')return {repositories:[...repos.values()].map(show)};
  if(route==='/user/repos'){if(method==='GET')return [...repos.values()].map(show);if(repos.has(body.name))stop(422,'name already exists');const repo={id:++serial,name:body.name,description:body.description,refs:{},pushed:new Date().toISOString()};repos.set(body.name,repo);return show(repo);}
  const match=route.match(/^\/repos\/\w+\/([^/]+)(.*)$/),repo=match&&repos.get(match[1]);if(!repo)stop(404,'Not Found');const rest=match[2];
  if(!rest)return show(repo);
  if(rest.startsWith('/contents/')){
    const file=decodeURIComponent(rest.slice(10)),tree=repo.refs.main?{...treeOf(repo.refs.main)}:{},old=tree[file];
    if(method==='GET'){if(!old)stop(404,'Not Found');const value=objects.get(old).value;return raw?value:{sha:old,content:value.toString('base64'),encoding:'base64',size:value.length};}
    if(old&&body.sha!==old)stop(body.sha?409:422,'sha was not supplied or changed');
    if(method==='DELETE')delete tree[file];else tree[file]=put('blob',Buffer.from(body.content,'base64'));
    const sha=repo.refs.main=commit(repo,tree);repo.pushed=new Date().toISOString();return {content:{sha:tree[file]},commit:{sha}};
  }
  if(!repo.refs.main&&rest.startsWith('/git/'))stop(409,'Git Repository is empty.');
  if(rest.startsWith('/git/ref/heads/')){const sha=repo.refs[rest.slice(15)];return sha?{object:{sha}}:stop(404,'Not Found');}
  if(rest==='/git/refs'){repo.refs[body.ref.replace('refs/heads/','')]=body.sha;return {object:{sha:body.sha}};}
  if(rest.startsWith('/git/refs/heads/')){const name=rest.slice(16);if(!body.force&&objects.get(body.sha).value.parents[0]!==repo.refs[name])stop(422,'Update is not a fast forward');repo.refs[name]=body.sha;repo.pushed=new Date().toISOString();return {object:{sha:body.sha}};}
  if(rest==='/git/blobs')return {sha:put('blob',Buffer.from(body.content,body.encoding==='base64'?'base64':'utf8'))};
  if(rest.startsWith('/git/blobs/')){const value=(objects.get(rest.slice(11))||stop(404,'Not Found')).value;return raw?value:{content:value.toString('base64'),encoding:'base64',size:value.length};}
  if(rest==='/git/trees'){const tree={...body.base_tree?treeOf(body.base_tree):{}};for(const entry of body.tree){if(entry.sha===null)delete tree[entry.path];else tree[entry.path]=entry.sha??put('blob',Buffer.from(entry.content));}return {sha:put('tree',tree)};}
  if(rest.startsWith('/git/trees/')){const key=rest.slice(11);return {sha:key,truncated:false,tree:Object.entries(treeOf(repo.refs[key]||key)).map(([path,sha])=>({path,sha,type:'blob',mode:'100644',size:objects.get(sha).value.length}))};}
  if(rest==='/git/commits')return {sha:put('commit',{tree:body.tree,parents:body.parents,message:body.message,date:new Date().toISOString()})};
  if(rest.startsWith('/git/commits/')){const found=objects.get(rest.slice(13))||stop(404,'Not Found');return {sha:rest.slice(13),tree:{sha:found.value.tree},parents:found.value.parents.map(sha=>({sha}))};}
  if(rest==='/commits'){const list=[];for(let sha=repo.refs[url.searchParams.get('sha')]||repo.refs.main;sha&&list.length<30;sha=objects.get(sha).value.parents[0]){const {message,date}=objects.get(sha).value;list.push({sha,commit:{message:message||'Aztex: automatic report backup',author:{name:OWNER,date}},author:{login:OWNER},parents:objects.get(sha).value.parents.map(value=>({sha:value}))});}return list;}
  if(rest==='/collaborators')return [OWNER,'mei'].map((login,index)=>({id:index+7,login,permissions:{push:true}}));
  return stop(404,`Not simulated: ${method} ${route}`);
}
const person=request=>/AztexUser\/(\w+)/.exec(request.headers['user-agent']||'')?.[1]||OWNER;
function lab(route,login=OWNER){
  if(route==='/health')return {configured:true,mode:'peer'};
  if(route==='/auth/logout'){control.signedIn=false;return {};}
  if(!control.signedIn)stop(401,'Sign in');
  if(route==='/me')return {id:login===OWNER?'7':String(100+login.length),login,appSlug:'aztex-test'};
  if(route==='/auth/token')return {token:'pretend',expires:Date.now()+3600000};
  if(route==='/invitations')return {invitations:[]};
  return stop(404,`Not simulated: ${route}`);
}
const server=http.createServer(async(request,response)=>{
  const url=new URL(request.url,origin);
  response.setHeader('Access-Control-Allow-Origin',request.headers.origin||origin);response.setHeader('Access-Control-Allow-Credentials','true');response.setHeader('Access-Control-Allow-Headers','authorization,content-type,x-github-api-version');response.setHeader('Access-Control-Allow-Methods','GET,POST,PUT,PATCH,DELETE');
  if(request.method==='OPTIONS')return response.writeHead(204).end();
  const json=(status,value)=>response.writeHead(status,{'Content-Type':'application/json'}).end(JSON.stringify(value));
  if(url.pathname==='/control'){
    for(const [key,value]of url.searchParams)control[key]=key==='delay'?Number(value):key==='signedIn'?value==='1':value;
    const requests=log;log=[];
    return json(200,{control,requests,repositories:Object.fromEntries([...repos.values()].map(repo=>[repo.name,repo.refs.main?Object.fromEntries(Object.entries(treeOf(repo.refs.main)).map(([name,sha])=>[name,objects.get(sha).value.length])):{}]))});
  }
  const service=url.pathname.startsWith('/gh/')?'gh':url.pathname.startsWith('/lab/')?'lab':'';
  if(service){
    let text='';for await(const chunk of request)text+=chunk;
    url.pathname=url.pathname.slice(service.length+1);
    if(service==='gh'){log.push(`${request.method} ${url.pathname}`);await new Promise(done=>setTimeout(done,control.delay));}
    try{
      if(control.fail&&url.pathname.includes(control.fail))stop(500,'Pretend failure');
      const raw=/raw/.test(request.headers.accept||''),value=service==='gh'?api(request.method,url,text?JSON.parse(text):undefined,raw):lab(url.pathname,person(request));
      if(Buffer.isBuffer(value))response.writeHead(200,{'Content-Type':'application/octet-stream'}).end(value);else json(200,value);
    }catch(error){json(error.status||500,{message:error.message,error:error.message});}
    return;
  }
  const relative=decodeURIComponent(url.pathname).replace(/^\/AzTex\/?/,'')||'index.html',file=path.join(root,relative);
  if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return response.writeHead(404).end();
  const type=types[path.extname(file)]||'application/octet-stream';response.setHeader('Content-Type',type);response.setHeader('Cache-Control','no-store');
  if(/\.m?js$/.test(file)){response.end(fs.readFileSync(file,'utf8').replaceAll('https://lab-api.vocaldive.com',`${origin}/lab`).replaceAll('https://api.github.com',`${origin}/gh`));return;}
  if(process.env.UI_LANGUAGE&&path.basename(file)==='userdata.json'){response.end(fs.readFileSync(file,'utf8').replace(/("language":\s*)"[^"]*"/,`$1"${process.env.UI_LANGUAGE}"`));return;}
  fs.createReadStream(file).pipe(response);
});
// The same small relay as cloud/src/peer/signal.ts: it only introduces browsers to each other.
const {default:ws}=await import(path.resolve(import.meta.dirname,'../../node_modules/.pnpm/ws@8.23.1/node_modules/ws/index.js')).catch(()=>({}));
if(ws)new ws.WebSocketServer({server}).on('connection',(socket,request)=>{
  const [,,kind,room]=new URL(request.url,origin).pathname.split('/');Object.assign(socket,{kind,room,topics:new Set()});socket.send('{"type":"connected","storesReports":false}');
  socket.on('message',raw=>{const message=JSON.parse(raw);
    if(message.type==='ping')socket.send('{"type":"pong"}');
    else if(message.type==='subscribe')message.topics?.forEach(topic=>socket.topics.add(topic));
    else if(message.type==='unsubscribe')message.topics?.forEach(topic=>socket.topics.delete(topic));
    else if(message.type==='publish')for(const other of peers)if(other!==socket&&other.kind==='signal'&&other.room===room&&other.topics.has(message.topic))other.send(JSON.stringify({type:'publish',topic:message.topic,data:message.data}));
  });
  peers.add(socket);socket.on('close',()=>peers.delete(socket));
});
server.listen(port,'127.0.0.1',()=>console.log(`${origin}/AzTex/`));
