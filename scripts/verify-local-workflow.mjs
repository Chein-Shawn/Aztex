// Real engine checks under Node using the deployed WebAssembly assets. This is not browser UI QA.
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {planEngines,executeEnginePlan} from '../src/services/AutomaticLaTeXCompiler.ts';
import {proposeRepair} from '../local-ai/bridge.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const output=path.resolve(root,'../validation/local-workflow');await fs.mkdir(output,{recursive:true});
const assets=path.join(root,'public/core/busytex'),nativeFetch=globalThis.fetch;
const quiet={log(){},warn(){},error(){}};
const sandbox=vm.createContext({console:quiet,process,require:createRequire(import.meta.url),Buffer,WebAssembly,Response,URL,TextEncoder,TextDecoder,ArrayBuffer,Uint8Array,Uint32Array,Int32Array,setTimeout,clearTimeout,setInterval,clearInterval,performance,__dirname:assets,__filename:path.join(assets,'busytex.js')});
// BusyTeX's on-demand package callback uses synchronous XHR inside its worker.
// This Node-only host adapter uses curl against that one configured public package service.
const remoteCache=new Map();
sandbox.XMLHttpRequest=class {
  open(method,url){if(method!=='GET'||new URL(url).origin!=='https://texlive2026.texlyre.org')throw new Error('Unexpected package endpoint');this.url=url;}
  send(){let result=remoteCache.get(this.url);if(!result){result=execFileSync('/usr/bin/curl',['--silent','--show-error','--max-time','30','--write-out','\n%{http_code}',this.url],{maxBuffer:25*1048576,timeout:35000});remoteCache.set(this.url,result);}this.status=Number(result.subarray(-3).toString());const body=result.subarray(0,-4);this.response=body.buffer.slice(body.byteOffset,body.byteOffset+body.byteLength);}
};
sandbox.self=sandbox;
sandbox.fetch=async url=>{
  const filename=String(url).startsWith('file:')?fileURLToPath(url):String(url);
  if(!filename.startsWith(assets+path.sep))throw new Error('Engine verification only reads local assets');
  return new Response(await fs.readFile(filename),{headers:{'Content-Type':filename.endsWith('.wasm')?'application/wasm':'application/octet-stream'}});
};
const load=async filename=>{vm.runInContext(await fs.readFile(filename,'utf8'),sandbox,{filename});};
await load(path.join(assets,'busytex_pipeline.js'));
const Pipeline=sandbox.BusytexPipeline;
const engineStarted=performance.now();
const pipeline=new Pipeline(path.join(assets,'busytex.js'),path.join(assets,'busytex.wasm'),[],[path.join(assets,'texlive-recommended.js')],[],()=>{},()=>{},true,load);
await pipeline.on_initialized_promise;
const engineInitMs=performance.now()-engineStarted;
const drivers={'busytex-pdftex':'pdftex_bibtex8','busytex-xetex':'xetex_bibtex8_dvipdfmx','busytex-luatex':'luahbtex_bibtex8'};
async function run(name,files,plan,main='main.tex'){
  const started=performance.now(),requestsBefore=remoteCache.size;
  const result=await executeEnginePlan(plan,async engine=>{
    if(!drivers[engine])throw new Error('This Node harness supports BusyTeX engines only');
    const compiled=await pipeline.compile([...files.map(f=>({path:f.path,contents:f.content})),{path:'.aztex-project',contents:name.replace(/-(first|repeat)$/,'')}],main,null,null,null,true,'silent',drivers[engine],[],process.argv.includes('--offline')?'':'https://texlive2026.texlyre.org',false);
    return {status:compiled.exit_code,log:compiled.log,pdf:compiled.pdf||undefined};
  });
  await fs.writeFile(path.join(output,`${name}.log`),result.log);
  if(result.status===0&&result.pdf){assert.equal(Buffer.from(result.pdf).subarray(0,5).toString(),'%PDF-');await fs.writeFile(path.join(output,`${name}.pdf`),result.pdf);}
  console.log(JSON.stringify({test:name,status:result.status,engine:result.engine,pdfBytes:result.pdf?.length||0,engineInitMs,totalMs:performance.now()-started,newPackageRequests:remoteCache.size-requestsBefore,attempts:result.attempts}));
  return result;
}
if(process.argv.includes('--benchmark-template')){
  for(const template of ['article','superconductor']){
    const base=path.join(root,'templates',template),manifest=JSON.parse(await fs.readFile(path.join(base,'manifest.json'),'utf8'));
    const files=await Promise.all(manifest.files.map(async name=>({path:name,content:/\.(tex|bib|txt)$/i.test(name)?await fs.readFile(path.join(base,name),'utf8'):new Uint8Array(await fs.readFile(path.join(base,name)))})));
    const plan=planEngines(files.filter(f=>typeof f.content==='string'),'main.tex','busytex-xetex',true);
    for(const kind of ['first','repeat'])assert.equal((await run(`${template}-${kind}`,files,plan)).status,0);
  }
  pipeline.terminate();process.exitCode=0;
}else{
const english='\\documentclass{article}\n\\begin{document}\nAztex workflow test. $E=mc^2$.\n\\end{document}';
assert.equal((await run('english',[{path:'main.tex',content:english}],planEngines([{path:'main.tex',content:english}],'main.tex','busytex-pdftex',true))).status,0);
const unicode='\\documentclass{article}\n\\usepackage{fontspec}\n\\setmainfont{Latin Modern Roman}\n\\begin{document}\nUnicode engine test.\n\\end{document}';
const unicodeFiles=[{path:'main.tex',content:unicode}];
const fallback=await run('fallback',unicodeFiles,{engines:['busytex-pdftex','busytex-xetex'],reason:'default'});
assert.equal(fallback.status,0);assert.equal(fallback.attempts.length,2);assert.equal(fallback.engine,'busytex-xetex');
assert.notEqual((await run('fixed-pdftex',unicodeFiles,planEngines(unicodeFiles,'main.tex','busytex-pdftex',false))).status,0);
const broken='\\documentclass{article}\n\\begin{document}\n\\textbf{A report with a missing brace.\n\\end{document}';
const failed=await run('broken',[{path:'main.tex',content:broken}],planEngines([{path:'main.tex',content:broken}],'main.tex','busytex-pdftex',true));assert.notEqual(failed.status,0);
if(process.argv.includes('--with-ai')){
  const proposal=await proposeRepair({files:[{path:'main.tex',content:broken}],prompt:'Repair only the LaTeX syntax error. Keep the report text. Return the complete corrected main.tex.',log:failed.log.slice(-200000)});
  assert.equal(proposal.edits.length,1);assert.equal(proposal.edits[0].base,broken);
  await fs.writeFile(path.join(output,'ai-proposal.json'),JSON.stringify(proposal,null,2));
  const repaired=[{path:'main.tex',content:proposal.edits[0].content}];
  assert.equal((await run('ai-repaired',repaired,planEngines(repaired,'main.tex','busytex-pdftex',true))).status,0);
}
if(process.argv.includes('--with-template')){
  const base=path.join(root,'templates/superconductor'),manifest=JSON.parse(await fs.readFile(path.join(base,'manifest.json'),'utf8'));
  const files=await Promise.all(manifest.files.map(async name=>({path:name,content:/\.(tex|bib|txt)$/i.test(name)?await fs.readFile(path.join(base,name),'utf8'):new Uint8Array(await fs.readFile(path.join(base,name)))})));
  const sources=files.filter(f=>typeof f.content==='string');assert.equal((await run('superconductor',files,planEngines(sources,'main.tex','busytex-xetex',true))).status,0);
}
if(process.argv.includes('--with-catalog')){
  for(const template of ['article','math-notes','beamer']){
    const base=path.join(root,'templates',template),manifest=JSON.parse(await fs.readFile(path.join(base,'manifest.json'),'utf8'));
    const files=await Promise.all(manifest.files.map(async name=>({path:name,content:await fs.readFile(path.join(base,name),'utf8')})));
    assert.equal((await run(template,files,planEngines(files,'main.tex','busytex-pdftex',true))).status,0);
  }
}
pipeline.terminate();globalThis.fetch=nativeFetch;

process.exitCode=0; // Intentional negative compilation cases set Emscripten's process exit code.
}
