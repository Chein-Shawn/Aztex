// Decides whether the live engine may be used: for one report, compares what it
// makes with a full compile by the untouched engine, page by page, and then
// edits the report many times in a row.
//   node tests/live-engine/feasibility.mjs <case> [edits=100]
// Prints one line of JSON; exits with 1 when anything differs.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {assets,compile,createWorker} from './harness.mjs';
import {CASES,edited,spots} from './cases.mjs';

const [name,count='100']=process.argv.slice(2),reference=process.env.REFERENCE,project=CASES[name],{engine}=project;
// Offsets do not depend on the engine, so both processes agree on them.
const helpers={};await import('node:vm').then(async vm=>{const box=vm.createContext({TextDecoder,TextEncoder,performance,BusytexPipeline:class{compile(){}_run_cmd(){}}});box.self=box;vm.runInContext(fs.readFileSync(path.join(assets,'../../../src/extensions/texlyre-busytex/live-engine.js'),'utf8'),box);Object.assign(helpers,box.aztexLive);});
const original=project.files(),places=spots(project,original,helpers.placesIn),changed=edited(original,[[places[3%places.length],engine==='xetex'?'A visible change 甲乙丙.':'A visible change.']]);
const dates=bytes=>Buffer.from(bytes).toString('latin1').replace(/ XeTeX output [\d.:]+/,'').replace(/\/(?:CreationDate|ModDate) ?\([^)]*\)/g,'').replace(/\/ID ?\[[^\]]*\]/g,'');
const kind=engine==='xetex'?'xdv':'pdf',output=async worker=>{const {FS}=await worker.pipeline.Module;return Uint8Array.from(FS.readFile(`main.${kind}`));};

// Pages holding a relieved picture (see live-engine.js) are drawn along another way
// and may differ by rounding, which is at most this much of 255 in any colour.
const ROUNDING=12;
const alike=(one,other)=>{const a=fs.readFileSync(one),b=fs.readFileSync(other);if(a.length!==b.length)return Infinity;let most=0;for(let at=0;at<a.length;at++)if(a[at]!==b[at])most=Math.max(most,Math.abs(a[at]-b[at]));return most;};
/** The pictures inside a PDF, unpacked: their pixels must be the very same. */
const pixels=(file,at)=>{
  const rows=spawnSync('pdfimages',['-list',file],{encoding:'utf8'}).stdout.split('\n').slice(2).filter(Boolean).map(row=>row.trim().split(/\s+/));
  fs.mkdirSync(at,{recursive:true});spawnSync('pdfimages',[file,path.join(at,'i')]);
  return fs.readdirSync(at).sort().filter((_,number)=>rows[number][2]==='image').map(entry=>crypto.createHash('sha256').update(fs.readFileSync(path.join(at,entry))).digest('hex'));
};

// The untouched engine works in a process of its own, at the same time.
if(reference){
  const worker=await createWorker();
  for(const [label,files] of [['original',original],['changed',changed]]){
    const result=await compile(worker,files,{engine});if(!result.pdf)throw new Error(result.log.slice(-1500));
    fs.writeFileSync(path.join(reference,`${label}.pdf`),result.pdf);fs.writeFileSync(path.join(reference,`${label}.out`),await output(worker));
  }
  process.exit(0);
}
const folder=fs.mkdtempSync(path.join(os.tmpdir(),'aztex-live-')),child=spawn(process.execPath,process.argv.slice(1),{env:{...process.env,REFERENCE:folder},stdio:'inherit'});
const referenceDone=new Promise((resolve,reject)=>child.on('exit',code=>code?reject(new Error('The reference compile failed.')):resolve()));
const median=list=>[...list].sort((a,b)=>a-b)[list.length>>1],round=value=>Math.round(value);
const problems=[],worker=await createWorker({wasm:path.join(assets,'busytex-live.wasm')});
worker.box.console.warn=(...parts)=>problems.push(parts.map(String).join(' '));
const {answer,start}=worker.box.aztexLive,live=await start(worker.pipeline),ask=request=>answer(worker.pipeline,request);
try{
  const report={case:name,engine};
  let from=performance.now();const exact=await compile(worker,original,{engine});report.firstExact=round(performance.now()-from);
  report.checkpointMB=round(live.checkpoint.image.data.length/1e6);
  const outputs={exact:await output(worker)},pdf={exact:exact.pdf};
  const all=Array.from({length:500},(_,page)=>page+1);
  const settle=async files=>{let last;for(let pass=0;pass<4;pass++){last=await ask({type:'preview',files,main:'main.tex',engine,pages:all,full:true});if(!last.rerun)break;}return last;};
  let last=await settle(original);outputs.original=await output(worker);pdf.original=last.pdf;report.pages=last.pageCount;report.from=last.from;
  last=await settle(changed);outputs.changed=await output(worker);pdf.changed=last.pdf;
  await referenceDone;
  // The typeset pages themselves, to the byte, apart from the time of day.
  for(const [label,against] of [['exact','original'],['original','original'],['changed','changed']])
    if(dates(outputs[label])!==dates(fs.readFileSync(path.join(folder,`${against}.out`))))problems.push(`${label}: typeset output differs from a full compile`);
  // The converted pages, as pictures: one page at a time against the full PDF.
  const pictures=(file,at)=>{fs.mkdirSync(at,{recursive:true});const run=spawnSync('pdftoppm',['-r','40',file,path.join(at,'p')]);if(run.status)throw new Error(String(run.stderr));return fs.readdirSync(at).sort().map(entry=>crypto.createHash('sha256').update(fs.readFileSync(path.join(at,entry))).digest('hex'));};
  const wanted=pictures(path.join(folder,'changed.pdf'),path.join(folder,'full')),converts=[];
  if(engine==='pdftex'){fs.writeFileSync(path.join(folder,'live.pdf'),last.pdf);const got=pictures(path.join(folder,'live.pdf'),path.join(folder,'live'));report.same=got.filter((hash,page)=>hash===wanted[page]).length;}
  else{
    report.same=0;
    for(let page=1;page<=wanted.length;page++){
      const t=performance.now(),one=await ask({type:'pages',pages:[page]});converts.push(performance.now()-t);const file=path.join(folder,'one.pdf');fs.writeFileSync(file,one.pdf);
      const at=path.join(folder,`one-${page}`),got=pictures(file,at),full=fs.readdirSync(path.join(folder,'full')).sort()[page-1];
      if(got.length===1&&got[0]===wanted[page-1])report.same++;else{const off=got.length===1?alike(path.join(at,fs.readdirSync(at)[0]),path.join(folder,'full',full)):Infinity;(report.rounded??=[]).push(`${page}:${off}`);if(off<=ROUNDING)report.near=(report.near??0)+1;}
    }
    report.onePageMs=round(median(converts));
  }
  // The exact compile, which takes pictures over as they are packed.
  fs.writeFileSync(path.join(folder,'exact.pdf'),pdf.exact);const plainPages=pictures(path.join(folder,'original.pdf'),path.join(folder,'plain')),exactPages=pictures(path.join(folder,'exact.pdf'),path.join(folder,'exact'));
  report.exactSame=exactPages.filter((hash,page)=>hash===plainPages[page]).length;report.exactMB=[plainPages.length&&round(fs.statSync(path.join(folder,'original.pdf')).size/1e4)/100,round(pdf.exact.length/1e4)/100];
  const names=fs.readdirSync(path.join(folder,'plain')).sort(),offs=exactPages.flatMap((hash,page)=>hash===plainPages[page]?[]:[alike(path.join(folder,'plain',names[page]),path.join(folder,'exact',names[page]))]);if(offs.length)report.exactRounded=offs;
  if(exactPages.length!==plainPages.length||offs.some(off=>off>ROUNDING))problems.push(`exact compile: pages differ by ${offs}`);
  const before=pixels(path.join(folder,'original.pdf'),path.join(folder,'pixels-plain')),after=pixels(path.join(folder,'exact.pdf'),path.join(folder,'pixels-exact'));report.samePictures=`${after.filter((hash,number)=>hash===before[number]).length} of ${before.length}`;if(before.join()!==after.join())problems.push(`pictures: only ${report.samePictures} have the same pixels`);
  report.wanted=wanted.length;if(report.same+(report.near??0)!==wanted.length||wanted.length!==last.pageCount)problems.push(`pages: ${report.same} of ${wanted.length} look the same`);
  // Slides may stop after the edited one: what is there must be right as well.
  await settle(original);const early=await ask({type:'preview',files:changed,main:'main.tex',engine,pages:all});
  if(early.partial){fs.writeFileSync(path.join(folder,'early.pdf'),early.pdf);const got=pictures(path.join(folder,'early.pdf'),path.join(folder,'early'));report.early=`${got.filter((hash,page)=>hash===wanted[page]).length} of ${got.length}`;if(got.some((hash,page)=>hash!==wanted[page]))problems.push(`early finish: ${report.early} pages look the same`);}
  // Typing: ten letters at a place, a rest, then another place.
  const slow=[],typed=new Map(),first=[],next=[],rests=[],heaps=[],resident=[],{Module}=live;let streams=0;
  for(let edit=0;edit<Number(count);edit++){
    const turn=Math.floor(edit/10)%places.length;typed.set(turn,`Edit in place ${turn}${' more'.repeat(edit%10)}`);
    const files=edited(original,[...typed].map(([turn,text])=>[places[turn],text]));
    const shown=await ask({type:'preview',files,main:'main.tex',engine,pages:[1+edit%report.pages]});
    if(!shown.ok||shown.from==='start'||shown.errors.length||!shown.pdf?.length)problems.push(`edit ${edit}: ${shown.from} ${shown.reason} ${shown.errors}`);
    (edit%10?next:first).push(shown.timings.total);
    if(shown.timings.total>600)slow.push([edit,shown.pages?.[0],shown.from,...Object.values(shown.timings).map(round)].join(' '));
    if(edit%10===9){rests.push((await ask({type:'preview',files,main:'main.tex',engine,pages:false,full:true})).timings.total);}
    heaps.push(Module.HEAPU8.length);streams=Math.max(streams,Module.FS.streams.filter(Boolean).length);
    if(edit%25===24||edit===0){globalThis.gc?.();resident.push(round(process.memoryUsage().rss/1e6));}
  }
  Object.assign(report,{edits:first.length+next.length,firstMs:round(median(first)),firstWorstMs:round(Math.max(...first)),nextMs:round(median(next)),nextWorstMs:round(Math.max(...next)),restMs:round(median(rests)),heapMB:[round(heaps[0]/1e6),round(heaps.at(-1)/1e6)],rssMB:resident,openFiles:streams,over600:slow});
  // After all that, the original text must still come out as at the start.
  await settle(original);if(dates(await output(worker))!==dates(outputs.original))problems.push('the original text no longer gives the original pages');
  report.problems=problems;console.log(JSON.stringify(report));
}finally{fs.rmSync(folder,{recursive:true,force:true});}
process.exit(problems.length?1:0);
