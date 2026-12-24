// Makes a second TeX engine that can stop while reading a file and go on later,
// which is what live preview needs. The engine itself is not rebuilt: Binaryen's
// Asyncify rewrites a copy, and the original file is only read.
//   node scripts/build-live-engine.mjs           writes busytex-live.wasm and .json
//   node scripts/build-live-engine.mjs --all     rewrites every function that might
//                                                be waiting on a read (slower TeX)
// See docs/LIVE_ENGINE.md.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import binaryen from 'binaryen';

const root=path.resolve(import.meta.dirname,'..'),folder=path.join(root,'public/core/busytex');
const source=path.join(folder,'busytex.wasm'),target=path.join(folder,'busytex-live.wasm'),notes=path.join(folder,'busytex-live.json');
// A large text form of the engine; always the same name, so only one is ever kept.
const working=path.join(os.tmpdir(),'aztex-live-engine.wat');
const PAUSE='wasi_snapshot_preview1.fd_read';
// Only the functions that are waiting when TeX asks for the first line of the
// body need rewriting, and those are always the same few: the program, its main
// loop, "next token", "next line", and the C library's reader. They were found by
// looking at the calls in progress there, in this one engine file (numbers count
// defined functions only; each list runs from the outermost call inwards).
// The inner ones are also the busiest in all of TeX, and rewriting makes them
// slower. So the main loop gets rewritten copies of its own (`copied`), and
// everyone else keeps calling the originals. LuaTeX is left out on purpose.
const KNOWN={sha256:'8d1988fc58cd1611c3cbd6bd986c3e607e5ff44f1d94252207ff7aae4cee72e0',reader:[22573,22661],
  paths:[{kept:[3,1539,964,1528],copied:[1179,1035,1552,22712,22713]},{kept:[3,538,100,528],copied:[271,135,792,794,22718]}]};
const FEATURES=['threads','bulk-memory','bulk-memory-opt','mutable-globals','nontrapping-float-to-int','reference-types','sign-ext','multivalue','call-indirect-overlong'];

const bytes=await fs.readFile(source),sha256=crypto.createHash('sha256').update(bytes).digest('hex');
const published=JSON.parse(await fs.readFile(path.join(root,'cloud/engine/manifest.json'),'utf8')).files['busytex.wasm'];
if(published.sha256!==sha256)throw new Error('busytex.wasm is not the published engine; publish it first.');
const whole=process.argv.includes('--all')||KNOWN.sha256!==sha256;
if(KNOWN.sha256!==sha256)console.warn('This engine has not been studied; every possible function will be rewritten.');

// How much memory is in use is kept at a fixed address, inside the function that
// asks the page for more. It is near the end of the file.
function heapTop(){
  const module=binaryen.readBinary(bytes);let grow;
  const count=module.getNumFunctions();
  for(let i=0;i<count&&!grow;i++){const info=binaryen.getFunctionInfo(module.getFunctionByIndex(i));if(info.base==='emscripten_resize_heap')grow=info.name;}
  if(!grow)throw new Error('The engine never asks for more memory.');
  for(let i=count-1;i>=0;i--){
    const info=binaryen.getFunctionInfo(module.getFunctionByIndex(i));if(!info.body)continue;
    const text=binaryen.emitText(info.body);if(!text.includes(`$${grow}\n`)&&!text.includes(`$${grow} `)&&!text.includes(`$${grow})`))continue;
    const read=/i32\.load (?:\$\S+ )?offset=(\d+)\s+\(i32\.const 0\)/.exec(text),write=/i32\.store (?:\$\S+ )?offset=(\d+)\s+\(i32\.const 0\)/.exec(text);
    if(!read||read[1]!==write?.[1])throw new Error('The end of memory in use was not found.');
    return Number(read[1]);
  }
  throw new Error('No function asks for more memory.');
}
/** How many functions the file itself defines, from its list of sections. */
function definedFunctions(){
  let at=8;const number=()=>{let value=0,shift=0,byte;do{byte=bytes[at++];value|=(byte&127)<<shift;shift+=7;}while(byte&128);return value>>>0;};
  while(at<bytes.length){const id=bytes[at++],size=number();if(id===3)return number();at+=size;}
  throw new Error('This file defines no functions.');
}
const run=(tool,args)=>new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[path.join(root,'node_modules/binaryen/bin',tool),...args],{stdio:['ignore','pipe','pipe']});let output='';
  child.stdout.on('data',part=>{output+=part;});child.stderr.on('data',part=>{output+=part;});
  child.on('close',code=>code?reject(new Error(output.slice(-2000))):resolve(output));
});
const temporary=`${target}.part`,features=FEATURES.map(name=>`--enable-${name}`),pause=['--asyncify',`--pass-arg=asyncify-imports@${PAUSE}`];

/** Writes the engine as text with the copies added at the end; returns their names. */
async function withCopies(){
  await run('wasm-dis',[source,...features,'-o',working]);let text=await fs.readFile(working,'utf8');
  const locate=number=>{const start=Math.max(...[' ','\n'].map(next=>text.indexOf(`\n (func $${number}${next}`))),end=text.indexOf('\n )\n',start+1);if(start<0||end<0)throw new Error(`Function ${number} was not found.`);return [start+1,end+4];};
  const added=[];
  for(const {kept,copied} of KNOWN.paths){
    const redirect=code=>code.replace(/\(call \$(\d+)(?=[\s)])/g,(call,number)=>copied.includes(Number(number))?`${call}c`:call);
    for(const number of copied){const [from,to]=locate(number);added.push([`${number}c`,redirect(text.slice(from,to)).replace(`(func $${number}`,`(func $${number}c`)]);}
    for(const number of kept){const [from,to]=locate(number);text=text.slice(0,from)+redirect(text.slice(from,to))+text.slice(to);}
  }
  const end=text.lastIndexOf('\n)');await fs.writeFile(working,`${text.slice(0,end)}\n${added.map(([,code])=>code).join('')}${text.slice(end+1)}`);
  return added.map(([name])=>name);
}
// Browsers number functions with the imported ones first.
const imports=WebAssembly.Module.imports(await WebAssembly.compile(bytes)).filter(entry=>entry.kind==='function').length;
let rewritten;
if(whole){
  const output=await run('wasm-opt',[source,...pause,'--pass-arg=asyncify-verbose',...features,'-o',temporary]);
  rewritten=[...new Set([...output.matchAll(/^\[asyncify\] (\d+) (?:can change|is in)/gm)].map(match=>Number(match[1])+imports))];
}else{
  const added=await withCopies(),kept=[...new Set([...KNOWN.paths.flatMap(part=>part.kept),...KNOWN.reader])];
  await run('wasm-opt',[working,...pause,`--pass-arg=asyncify-onlylist@${[...kept,...added].join(',')}`,...features,'-o',temporary]);
  const defined=definedFunctions();rewritten=[...kept.map(number=>number+imports),...added.map((_,index)=>imports+defined+index)];
}
const top=heapTop(),live=await fs.readFile(temporary),exported=WebAssembly.Module.exports(await WebAssembly.compile(live)).map(entry=>entry.name);
for(const name of ['asyncify_start_unwind','asyncify_stop_unwind','asyncify_start_rewind','asyncify_stop_rewind','asyncify_get_state'])if(!exported.includes(name))throw new Error(`${name} is missing.`);
if(crypto.createHash('sha256').update(await fs.readFile(source)).digest('hex')!==sha256)throw new Error('The original engine changed while it was being read.');
await fs.rename(temporary,target);
await fs.writeFile(notes,JSON.stringify({engine:sha256,sha256:crypto.createHash('sha256').update(live).digest('hex'),size:live.length,heapTop:top,rewritten:rewritten.sort((a,b)=>a-b)})+'\n');
console.log(`${path.basename(target)}: ${(live.length/1e6).toFixed(1)} MB (was ${(bytes.length/1e6).toFixed(1)}), ${rewritten.length} functions rewritten, memory in use at ${top}.`);
