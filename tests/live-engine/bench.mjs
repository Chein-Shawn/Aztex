// How long things take, for docs/LIVE_ENGINE.md. Each run is a new process.
//   node tests/live-engine/bench.mjs <case> [runs=3]     prints medians as one line of JSON
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {assets,compile,createWorker} from './harness.mjs';
import {CASES,edited,spots} from './cases.mjs';

const [name,runs='3',part]=process.argv.slice(2),{engine}=CASES[name],wasm=path.join(assets,'busytex-live.wasm');
const timed=async work=>{const from=performance.now();const result=await work();return [Math.round(performance.now()-from),result];};
if(!part){
  const median=list=>list.sort((a,b)=>a-b)[list.length>>1],all={};
  for(const part of process.env.PARTS?.split(',')??['plain','live','startFull','startCore'])for(let run=0;run<Number(runs);run++){
    const {stdout,status,stderr}=spawnSync(process.execPath,[import.meta.filename,name,'1',part],{encoding:'utf8'});if(status)throw new Error(stderr);
    for(const [key,value] of Object.entries(JSON.parse(stdout)))(all[key]??=[]).push(value);
  }
  console.log(JSON.stringify({case:name,engine,runs:Number(runs),...Object.fromEntries(Object.entries(all).map(([key,list])=>[key,median(list)]))}));process.exit(0);
}
const out={},check=result=>{if(!result.pdf?.length)throw new Error(`No PDF: ${result.log?.slice(-800)}`);return result;};
// The app marks its projects, so that a compile can use what the last one left behind.
const files=[...CASES[name].files(),{path:'.aztex-project',contents:'bench'}];
if(part.startsWith('start')){
  // From nothing to the first PDF, without the download. The app loads one data file.
  const data=part==='startCore'?{core:true}:{packages:['texlive-recommended']};
  [out[part]]=await timed(async()=>check(await compile(await createWorker(data),files,{engine})));
}else{
  const live=part==='live',worker=await createWorker();const {placesIn,answer}=worker.box.aztexLive,places=spots(CASES[name],files,placesIn),write=text=>edited(files,[[places[4%places.length],text]]);
  // The ordinary engine as it was before this work, without lighter pictures.
  if(!live)worker.box.CompressionStream=undefined;
  if(live){
    const ask=request=>answer(worker.pipeline,{main:'main.tex',engine,wasm,remote_endpoint:worker.endpoint,...request});
    const [prepare,ready]=await timed(()=>ask({type:'prepare',files}));if(!ready.ok)throw new Error(`${ready.reason} ${ready.errors}`);out.prepare=prepare;
    const [settled]=await timed(async()=>check(await ask({type:'preview',pages:[1],full:true})));out.previewSame=settled;
    [out.previewFirstEdit]=await timed(async()=>check(await ask({type:'preview',files:write('One'),pages:[2]})));
    [out.previewNextEdit]=await timed(async()=>check(await ask({type:'preview',files:write('One more'),pages:[2]})));
    [out.otherPage]=await timed(async()=>check(await ask({type:'pages',pages:[1]})));
  }
  const key=live?'live':'plain';
  [out[`${key}Exact`]]=await timed(async()=>check(await compile(worker,files,{engine})));
  [out[`${key}ExactAfterEdit`]]=await timed(async()=>check(await compile(worker,write('One and more'),{engine})));
}
console.log(JSON.stringify(out));process.exit(0);
