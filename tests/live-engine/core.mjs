// Checks the small core data: the same reports must come out the same as with
// the full data. Also counts what had to be fetched.
//   node tests/live-engine/core.mjs <case|extra>
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {compile,createWorker} from './harness.mjs';
import {CASES} from './cases.mjs';
const text=(options,packages,body)=>[{path:'main.tex',contents:`\\documentclass${options}\n${packages}\n\\begin{document}\n\\section{A}Text \\textbf{bold} \\textit{it} $x^2$ ${body}\n\\end{document}\n`}];
// Things that are deliberately not in the core.
const EXTRA={
  fontname:['xetex',text('{article}','\\usepackage{fontspec}\\setmainfont{TeX Gyre Termes}','')],
  palatino:['pdftex',text('{article}','\\usepackage[T1]{fontenc}\\usepackage{mathpazo}','')],
  memoir:['pdftex',text('{memoir}','','')],
  koma:['pdftex',text('{scrreprt}','\\usepackage[T1]{fontenc}\\usepackage{chngcntr}','')],
  chem:['pdftex',text('{article}','\\usepackage{tikz-cd,marvosym}','\\begin{tikzcd}A\\arrow[r]&B\\end{tikzcd}')],
};
const name=process.argv[2],list=name==='extra'?Object.entries(EXTRA).map(([label,[engine,files]])=>({label,engine,files})):[{label:name,engine:CASES[name].engine,files:CASES[name].files()}];
const plain=bytes=>Buffer.from(bytes).toString('latin1').replace(/\/(?:CreationDate|ModDate) ?\([^)]*\)/g,'').replace(/\/ID ?\[[^\]]*\]/g,'');
// A finished PDF hides its time of day inside packed parts, so pages are compared
// as pictures, and XeTeX's typeset output to the byte.
const pictures=(pdf,label)=>{const folder=fs.mkdtempSync(path.join(os.tmpdir(),'aztex-core-')),file=path.join(folder,`${label}.pdf`);fs.writeFileSync(file,pdf);const run=spawnSync('pdftoppm',['-r','40',file,path.join(folder,'p')]);if(run.status)throw new Error(String(run.stderr));
  return fs.readdirSync(folder).filter(entry=>entry.endsWith('.ppm')).sort().map(entry=>crypto.createHash('sha256').update(fs.readFileSync(path.join(folder,entry))).digest('hex')).join();};
const typeset=async(worker,engine,pdf)=>engine==='xetex'?Buffer.from((await worker.pipeline.Module).FS.readFile('main.xdv')).toString('latin1').replace(/ XeTeX output [\d.:]+/,''):plain(pdf);
const [full,small]=await Promise.all([createWorker(),createWorker({core:true})]);let failed=false;
for(const {label,engine,files} of list){
  const a=await compile(full,files,{engine}),before=small.fetched.length,start=performance.now(),b=await compile(small,files,{engine}),ms=Math.round(performance.now()-start),sizes=small.fetched.slice(before);
  const same=Boolean(a.pdf?.length&&b.pdf?.length)&&await typeset(full,engine,a.pdf)===await typeset(small,engine,b.pdf)&&pictures(a.pdf,'full')===pictures(b.pdf,'core');if(!same)failed=true;
  console.log(JSON.stringify({report:label,engine,same,firstMs:ms,requests:sizes.length,fetchedKB:Math.round(sizes.reduce((sum,size)=>sum+size,0)/1e3),asked:small.asked.splice(0),...!a.pdf?.length||!b.pdf?.length?{noPdf:[a,b].map(result=>/^! .*$/m.exec(result.log)?.[0]??result.log.slice(-300))}:{}}));
}
process.exit(failed?1:0);
