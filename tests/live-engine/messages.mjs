// The message interface of docs/LIVE_ENGINE.md, with the real engines: starts with
// the ordinary engine, as the app does, and lets the worker change to the live one.
//   node tests/live-engine/messages.mjs [xetex|pdftex]
import assert from 'node:assert/strict';
import path from 'node:path';
import {assets,compile,createWorker,DRIVERS} from './harness.mjs';

const engine=process.argv[2]??'xetex',wasm=path.join(assets,'busytex-live.wasm'),worker=await createWorker(),{send,pipeline,box}=worker,done=[];
const check=async(what,work)=>{const from=performance.now();try{await work();done.push(what);console.log(`ok   ${what} (${Math.round(performance.now()-from)} ms)`);}catch(error){process.exitCode=1;console.log(`FAIL ${what}\n${error.stack.slice(0,300)}\n${error.stack.split('\n').slice(-6).join('\n')}`);}};
const paragraphs=Array.from({length:30},(_,number)=>`Paragraph ${number}. ${'Some words to fill the page. '.repeat(25)}`);
const text=(body,preamble='')=>`\\documentclass{article}\n\\usepackage{amsmath}\n${preamble}\\input{names}\n\\begin{document}\n${body}\n\\end{document}\n`;
const body=(extra='')=>[...paragraphs.slice(0,15),extra,...paragraphs.slice(15),'\\input{end}'].join('\n\n');
const files=[{path:'main.tex',contents:text(body())},{path:'names.tex',contents:'\\newcommand{\\who}{first}\n'},{path:'end.tex',contents:'The end, by \\who.\n'}];
const change=contents=>({changes:[{path:'main.tex',contents}]}),preview=(request={})=>send({type:'preview',pages:[1],wasm,...request});
const typeset=async()=>{const {FS}=await pipeline.Module;return Buffer.from(FS.readFile(engine==='xetex'?'main.xdv':'main.pdf')).toString('latin1').replace(/ XeTeX output [\d.:]+/,'').replace(/\/(?:CreationDate|ModDate) ?\([^)]*\)/g,'').replace(/\/ID ?\[[^\]]*\]/g,'');};

await check('the ordinary engine compiles before the live one is started',async()=>{const result=await compile(worker,files,{engine});assert.equal(result.exit_code,0);assert.ok(result.pdf.length);assert.equal((await pipeline.Module).asyncify_start_unwind,undefined);});
const plain=await typeset();
await check('a wrong address keeps the ordinary engine working',async()=>{
  const reply=await send({type:'prepare',files,main:'main.tex',engine,wasm:path.join(assets,'missing.wasm')});assert.equal(reply.ok,false);assert.equal(reply.reason,'failed');
  assert.equal((await compile(worker,files,{engine})).exit_code,0);
});
await check('prepare leaves a checkpoint',async()=>{const reply=await send({type:'prepare',files,main:'main.tex',engine,wasm});assert.equal(reply.ok,true,JSON.stringify(reply));assert.ok(reply.pageCount>1);assert.equal(reply.pdf,undefined);});
await check('the first preview starts from it and gives the ordinary pages',async()=>{const reply=await preview();assert.equal(reply.ok,true);assert.equal(reply.from,'checkpoint');assert.equal(reply.exact,false);assert.ok(reply.pdf.length&&reply.synctex.length);assert.equal(await typeset(),plain);});
await check('only the changed file has to be sent',async()=>{
  const first=await preview(change(text(body('Edit one.'))));assert.equal(first.from,'checkpoint');assert.notEqual(await typeset(),plain);
  const second=await preview(change(text(body('Edit one, more.'))));assert.equal(second.from,'nearby');assert.deepEqual([...second.errors],[]);
});
await check('other pages come without typesetting again',async()=>{const reply=await send({type:'pages',pages:[2,3]});assert.equal(reply.ok,true);assert.deepEqual(reply.pages&&[...reply.pages],engine==='xetex'?[2,3]:null);});
await check('of several waiting previews only the last is made',async()=>{
  const replies=await Promise.all(['a','b','c'].map(letter=>preview(change(text(body(`Edit ${letter}.`))))));
  assert.deepEqual(replies.map(reply=>Boolean(reply.superseded)),[true,true,false]);assert.equal(replies[2].ok,true);
});
await check('a mistake is reported and the next preview is sound again',async()=>{
  const broken=await preview(change(text(body('\\nosuchcommand here.'))));assert.equal(broken.ok,true);assert.match(broken.errors[0],/Undefined control sequence/);assert.ok(broken.pdf.length);
  const mended=await preview(change(text(body())));assert.deepEqual([...mended.errors],[]);assert.equal(await typeset(),plain);
});
await check('a file read by the preamble makes the checkpoint invalid',async()=>{
  const reply=await preview({changes:[{path:'names.tex',contents:'\\newcommand{\\who}{second}\n'}]});assert.equal(reply.from,'start');assert.equal(reply.checkpoint,true);
  assert.equal((await preview()).from,'checkpoint');
});
await check('so does the preamble itself',async()=>{assert.equal((await preview(change(text(body(),'\\setlength{\\parindent}{0pt}\n')))).from,'start');assert.equal((await preview(change(text(body())))).from,'start');});
await check('a file read by the text does not',async()=>{assert.notEqual((await preview({changes:[{path:'end.tex',contents:'Another end.\n'}]})).from,'start');});
await check('a removed file is really gone',async()=>{const reply=await preview({removed:['end.tex']});assert.match(reply.errors.join(),/end/);await preview({changes:[{path:'end.tex',contents:files[2].contents}]});});
await check('a preamble that stops TeX is named as the reason',async()=>{
  const reply=await send({type:'prepare',...change(text(body(),'\\usepackage{nosuchpackage}\n')),main:'main.tex',engine,wasm});assert.equal(reply.ok,false);assert.equal(reply.reason,'stopped');assert.match(reply.errors[0],/nosuchpackage/);
});
await check('a preamble that cannot be paused still gives pages',async()=>{
  const reply=await preview(change(`\\documentclass{article}\\begin{document}One line.\\end{document}`));assert.equal(reply.ok,true);assert.equal(reply.from,'start');assert.equal(reply.pageCount,1);
});
await check('an exact compile gives the ordinary result, twice',async()=>{
  for(let turn=0;turn<2;turn++){const reply=await send({type:'compile',files,main:'main.tex',engine,remote_endpoint:worker.endpoint});assert.equal(reply.exit_code,0);assert.ok(reply.pdf.length);assert.equal(await typeset(),plain);}
});
await check('an exact compile may use LuaLaTeX, which has no preview',async()=>{
  assert.equal((await preview({engine:'luatex'})).reason,'engine');assert.equal((await preview({engine})).ok,true);
});
await check('the ordinary call of the app still works, and still ends the same',async()=>{const result=await compile(worker,files,{engine});assert.equal(result.exit_code,0);assert.equal(await typeset(),plain);});
await check('after release the next preview starts from the beginning',async()=>{assert.equal((await send({type:'release'})).ok,true);assert.equal((await send({type:'pages',pages:[1]})).reason,'no-preview');assert.equal((await preview()).from,'start');});
await check('another report does not get the pages of the last one',async()=>{
  const reply=await send({type:'preview',files:[{path:'other.tex',contents:'\\documentclass{article}\n\\begin{document}\nOther.\n\\end{document}\n'}],main:'other.tex',engine,pages:[1],wasm});assert.equal(reply.pageCount,1);assert.equal(reply.from,'start');
});
await check('references made by the ordinary engine show in the first preview',async()=>{
  const other=await createWorker(),cited=[{path:'.aztex-project',contents:'one'},{path:'main.tex',contents:'\\documentclass{article}\n\\begin{document}\nAs shown \\cite{made}.\n\\bibliographystyle{plain}\\bibliography{made}\n\\end{document}\n'},{path:'made.bib',contents:'@article{made,title={A made-up title},author={Person, Example},journal={Tests},year={2020}}'}];
  assert.equal((await compile(other,cited,{engine})).exit_code,0);
  const reply=await other.send({type:'preview',files:cited,main:'main.tex',engine,pages:[1],wasm});assert.equal(reply.ok,true);assert.doesNotMatch(reply.log,/undefined references|Citation .* undefined/);
  // Another project with the same file names must not get them.
  assert.match((await other.send({type:'preview',files:cited.map(file=>file.path==='.aztex-project'?{...file,contents:'two'}:file),main:'main.tex',engine,pages:[1]})).log,/undefined references|Citation .* undefined/);
});
console.log(`${done.length} passed (${engine}, ${DRIVERS[engine]}).`);process.exit();
