// Runs the shipped TeX worker code in Node, with local files instead of a network.
// Nothing here reaches the internet: an unknown package is simply "not found".
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {createRequire} from 'node:module';

export const root=path.resolve(import.meta.dirname,'../..'),assets=path.join(root,'public/core/busytex');
const PKG=path.join(root,'cloud/engine/public/pkg'),BASE='https://mirror.test',ENDPOINT='https://texlive.test/';

/** A worker-like global with the pipeline loaded. `packages` are data bundles. */
export async function createWorker({packages=['texlive-basic','texlive-recommended'],wasm=path.join(assets,'busytex.wasm'),preload=true,verbose=false,extra=[],core=false}={}){
  // `core`: only the small data file, with everything else fetched when asked for.
  const small=core&&JSON.parse(fs.readFileSync(path.join(assets,'texlive-core.json'),'utf8'));if(core)packages=['texlive-core'];
  const asked=[],fetched=[],shelves=[PKG,...(small?[path.join(root,small.shelf)]:[])];
  class LocalRequest{
    #status=0;#body=null;#url='';responseText='';#timeout=0;#type='';
    get timeout(){return this.#timeout;}set timeout(value){this.#timeout=value;}
    get responseType(){return this.#type;}set responseType(value){this.#type=value;}
    get status(){return this.#status;}get response(){return this.#body;}
    open(_method,url){this.#url=url;}
    send(){
      const found=/^https:\/\/mirror\.test\/pkg\/([0-9a-f]+\.json)$/.exec(this.#url);
      const shelf=found&&shelves.find(shelf=>fs.existsSync(path.join(shelf,found[1])));
      if(shelf){this.#status=200;this.responseText=fs.readFileSync(path.join(shelf,found[1]),'utf8');fetched.push(this.responseText.length);return;}
      if(!found)asked.push(this.#url);
      this.#status=404;this.#body=new ArrayBuffer(0);
    }
  }
  const quiet={log(){},warn(){},error(){},info(){},debug(){}};
  const box=vm.createContext({
    console:verbose?console:quiet,process,Buffer,require:createRequire(import.meta.url),WebAssembly,Response,URL,TextEncoder,TextDecoder,
    ArrayBuffer,Uint8Array,Uint32Array,Int32Array,XMLHttpRequest:LocalRequest,atob,btoa,crypto,
    Blob,CompressionStream,DecompressionStream,setTimeout,clearTimeout,setInterval,clearInterval,performance,__dirname:assets,__filename:path.join(assets,'busytex.js'),
    AZTEX_ENGINE_MIRROR:{base:BASE,packages:small?.index??JSON.parse(fs.readFileSync(path.join(root,'cloud/engine/packages.json'),'utf8')).index},
  });
  // Messages, as between a page and its worker: send(request) resolves with the reply.
  const listeners=[],waiting=new Map();let number=0;
  box.addEventListener=(type,listener)=>{if(type==='message')listeners.push(listener);};
  box.postMessage=({live})=>{if(live)waiting.get(live.id)?.(live);};
  const send=request=>new Promise(resolve=>{const id=++number;waiting.set(id,resolve);for(const listener of listeners)listener({data:{live:{...request,id}}});});
  box.self=box;
  box.fetch=async url=>new Response(fs.readFileSync(String(url)),{headers:{'Content-Type':String(url).endsWith('.wasm')?'application/wasm':'application/octet-stream'}});
  const load=async file=>{vm.runInContext(fs.readFileSync(file,'utf8'),box,{filename:file});};
  await load(path.join(root,'src/extensions/texlyre-busytex/package-source.js'));
  await load(path.join(assets,'busytex_pipeline.js'));
  for(const file of extra)await load(path.join(root,file));
  const at=name=>path.join(assets,name),bundle=name=>name.includes('/')?name:at(`${name}.js`);
  const pipeline=new box.BusytexPipeline(at('busytex.js'),wasm,[],packages.map(bundle),[],()=>{},()=>{},preload,load);
  await pipeline.on_initialized_promise;
  box.pipeline=pipeline;
  return {box,pipeline,asked,fetched,endpoint:ENDPOINT,load,send};
}

/** Project files as the app passes them. */
export function readProject(directory){
  const files=[],walk=at=>{for(const entry of fs.readdirSync(at,{withFileTypes:true})){
    const full=path.join(at,entry.name);
    if(entry.name==='.DS_Store')continue;
    if(entry.isDirectory())walk(full);
    else files.push({path:path.relative(directory,full),contents:/\.(tex|bib|sty|cls|txt|json)$/i.test(entry.name)?fs.readFileSync(full,'utf8'):new Uint8Array(fs.readFileSync(full))});
  }};walk(directory);return files;
}
export const DRIVERS={xetex:'xetex_bibtex8_dvipdfmx',pdftex:'pdftex_bibtex8'};
export const compile=(worker,files,{engine='xetex',main='main.tex',rerun=null}={})=>
  worker.pipeline.compile(files.map(file=>({...file})),main,null,null,null,rerun,'silent',DRIVERS[engine],[],worker.endpoint);
