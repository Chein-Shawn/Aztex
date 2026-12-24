// Makes a small TeX data file for a first visit: only what the templates and
// common reports really open. Everything else stays available, one package folder
// at a time, through package-source.js.
//   node scripts/pack-core.mjs             writes texlive-core.js/.data/.json, and the
//                                          remaining folders to node_modules/.cache/aztex-core
//   node scripts/pack-core.mjs --publish   puts those folders with the published ones and
//                                          names their list in cloud/engine/packages.json
// The full data (basic + recommended) is only read. See docs/LIVE_ENGINE.md.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fork} from 'node:child_process';
import {createWorker,readProject,compile,root,assets} from '../tests/live-engine/harness.mjs';

const publish=process.argv.includes('--publish'),published=path.join(root,'cloud/engine/public/pkg'),shelf=publish?published:path.join(root,'node_modules/.cache/aztex-core');
const TEXMF='/texlive/texmf-dist',REMOTE='/tmp/texlive_remote',PIECE=1.5*1024*1024,WORKERS=3;
const lorem='The quick brown fox jumps over the lazy dog. $E=mc^2$, \\emph{emphasis}, \\textbf{bold}, \\textsf{sans}, \\texttt{mono}, \\textsc{small}. ';
const math='\\begin{equation}\\int_0^\\infty e^{-x^2}dx=\\frac{\\sqrt{\\pi}}{2},\\quad \\sum_{n=1}^{\\infty}\\alpha_n\\in\\mathcal{R}\\end{equation}';
const report=(kind,options,packages,body='',before='')=>`\\documentclass${options}{${kind}}\n${packages}\n${before}\n\\begin{document}\n${kind==='report'||kind==='book'?'\\chapter{One}':''}\\section{First}\\subsection{Second}${lorem}\n\n{\\large ${lorem}}{\\small ${lorem}}{\\footnotesize ${lorem}}\n${math}\n${body}\n\\end{document}\n`;
const table='\\begin{tabular}{lr}\\toprule a&b\\\\\\midrule 1&2\\\\\\bottomrule\\end{tabular}';
// Common ways to write a report. Not a list of what works: anything missing is fetched.
const SAMPLES=[
  ['pdftex',report('article','[11pt,a4paper]','\\usepackage[utf8]{inputenc}\\usepackage[T1]{fontenc}\\usepackage{lmodern,amsmath,amssymb,amsthm,graphicx,hyperref}','\\tableofcontents')],
  ['pdftex',report('article','','\\usepackage[margin=1in]{geometry}\\usepackage{booktabs,array,multirow,longtable,caption,subcaption,float}','\\begin{table}[H]\\caption{T}'+table+'\\end{table}')],
  ['pdftex',report('report','[12pt]','\\usepackage[T1]{fontenc}\\usepackage[english]{babel}\\usepackage{setspace,fancyhdr,titlesec,enumitem,xcolor,hyperref}','\\begin{itemize}[noitemsep]\\item a\\end{itemize}\\begin{enumerate}\\item b\\end{enumerate}','\\pagestyle{fancy}\\onehalfspacing')],
  ['pdftex',report('book','','\\usepackage{amsmath,makeidx,graphicx,microtype}','\\index{x}','\\makeindex')],
  ['pdftex',report('article','[twocolumn]','\\usepackage{natbib,amsmath,bm,dcolumn,siunitx,cleveref}','\\begin{align}a&=b\\\\c&=d\\end{align}\\SI{3}{\\metre}')],
  ['pdftex',report('article','','\\usepackage{tikz,pgfplots}\\pgfplotsset{compat=newest}\\usetikzlibrary{arrows.meta,positioning,calc}','\\begin{tikzpicture}\\draw[->](0,0)--(1,1);\\node[draw]at(2,2){x};\\end{tikzpicture}\\begin{tikzpicture}\\begin{axis}\\addplot{x^2};\\end{axis}\\end{tikzpicture}')],
  ['pdftex',report('article','','\\usepackage{listings,xcolor,verbatim,url}','\\begin{lstlisting}[language=Python]\nprint("x")\n\\end{lstlisting}')],
  ['pdftex',report('article','','\\usepackage{wrapfig,lipsum,parskip,textcomp,csquotes}')],
  ['pdftex',report('article','','\\usepackage{times,mathptmx,helvet,courier}')],
  ['pdftex',report('beamer','','\\usetheme{Madrid}\\usepackage[utf8]{inputenc}\\usepackage{booktabs}','\\begin{frame}{T}\\begin{block}{B}x\\end{block}\\end{frame}').replace('\\section{First}\\subsection{Second}','').replace(/\n\n\{\\large[\s\S]*?\\end\{equation\}/,'')],
  ['pdftex',report('scrartcl','','\\usepackage{amsmath,graphicx}')],
  ['xetex',report('article','[11pt]','\\usepackage{fontspec,amsmath,amssymb,graphicx,hyperref}','\\tableofcontents')],
  ['xetex',report('article','','\\usepackage{amsmath,unicode-math}')],
  ['xetex',report('report','[12pt,a4paper]','\\usepackage[margin=2.5cm]{geometry}\\usepackage{xeCJK,booktabs,longtable,float,caption,subcaption,multirow,enumitem,xcolor,hyperref}',table+'\\begin{itemize}\\item a\\end{itemize}')],
  ['xetex',report('article','','\\usepackage{xeCJK,indentfirst,setspace,fancyhdr,titlesec,listings,siunitx,cite,url}\\pagestyle{fancy}','\\SI{3}{K}')],
  ['xetex',report('beamer','','\\usepackage{xeCJK}\\usetheme{Madrid}','\\begin{frame}{T}x $a=b$\\end{frame}').replace('\\section{First}\\subsection{Second}','').replace(/\n\n\{\\large[\s\S]*?\\end\{equation\}/,'')],
  ['xetex',report('article','','\\usepackage{tikz,xeCJK,bm,mathtools}','\\begin{tikzpicture}\\draw(0,0)circle(1);\\end{tikzpicture}')],
];
const TEMPLATES=[['article','pdftex'],['article','xetex'],['math-notes','pdftex'],['math-notes','xetex'],['beamer','pdftex'],['beamer','xetex'],['superconductor','xetex']];
const jobs=[...TEMPLATES.map(([name,engine])=>({name,engine,files:()=>readProject(path.join(root,'templates',name))})),...SAMPLES.map(([engine,text],index)=>({name:`sample ${index+1}`,engine,files:()=>[{path:'main.tex',contents:text.replace('\\begin{document}',match=>text.includes('xeCJK')?`\\setCJKmainfont[Path=fonts/]{NotoSerifTC-Regular.otf}${match}中文測試，內文。`:match)},...text.includes('xeCJK')?readProject(path.join(root,'templates/superconductor')).filter(file=>/NotoSerif/.test(file.path)):[]]}))];

/** Runs some of the reports and reports every TeX file they opened. */
async function watch(numbers){
  const worker=await createWorker(),{FS}=await worker.pipeline.Module,opened=new Set(),missed=new Set(),problems=[],open=FS.open,run=worker.pipeline._run_cmd;let fonts=null;
  FS.open=function(...args){const stream=open.apply(this,args),name=stream?.path;
    if(!name||!FS.isFile(stream.node.mode)||!(name.startsWith('/texlive/')||name.startsWith(REMOTE)))return stream;
    if(fonts&&/\/fonts\/(?:type1|opentype|truetype)\//.test(name))fonts.set(name,(fonts.get(name)??0)+1);else opened.add(name);return stream;};
  // Some files are only looked for: TeX finds one and then reads another in its place.
  const lookup=FS.lookupPath;FS.lookupPath=function(...args){const found=lookup.apply(this,args);if(found.node&&FS.isFile(found.node.mode)&&/^\/texlive\/.*\/tex\//.test(found.path))opened.add(found.path);return found;};
  // What was asked for and does not exist: known answers save the first request.
  const Request=worker.box.XMLHttpRequest;worker.box.XMLHttpRequest=class extends Request{open(method,url,...rest){this.question=/\/(\d+)\/([^/]+)$/.exec(url);super.open(method,url,...rest);}send(body){super.send(body);const [,format,name]=this.question??[];if(this.status===404&&/\.(?:vf|ovf|ofm|clo|cfg|dfu|rtx)$/.test(name))missed.add(`${format}/${decodeURIComponent(name)}`);}};
  worker.pipeline._run_cmd=function(...args){
    if(args[2][0]!=='xelatex')return run.apply(this,args);
    // XeTeX's font finder opens every font equally often; those really used are opened again.
    fonts=new Map();try{return run.apply(this,args);}finally{const usual=new Map();for(const [name,times] of fonts){const kind=name.slice(-3);usual.set(kind,Math.min(times,usual.get(kind)??Infinity));}for(const [name,times] of fonts)if(times>usual.get(name.slice(-3)))opened.add(name);fonts=null;}
  };
  for(const number of numbers){
    const job=jobs[number],result=await compile(worker,job.files(),{engine:job.engine});
    const error=/^! .*$/m.exec(result.log)?.[0];if(!result.pdf?.length||error)problems.push(`${job.name} (${job.engine}): ${error??'no PDF'}`);
  }
  const fetched=[...opened].filter(name=>name.startsWith(REMOTE)&&!name.endsWith('.misses.json')).map(name=>[name,Buffer.from(FS.readFile(name)).toString('base64')]);
  process.send({opened:[...opened].filter(name=>name.startsWith('/texlive/')),fetched,missed:[...missed],problems},()=>process.exit(0));
}
if(process.argv.includes('--watch')){await watch(JSON.parse(process.argv.at(-1)));await new Promise(()=>{});}

// The heaviest report gets a process of its own first; the rest are dealt out.
const heavy=jobs.findIndex(job=>job.name==='superconductor'),order=[heavy,...jobs.keys().filter(number=>number!==heavy)],hands=Array.from({length:WORKERS},()=>[]);
order.forEach((number,index)=>hands[index===0?0:index%WORKERS===0&&index<4?1:index%WORKERS].push(number));
const seen=await Promise.all(hands.map(hand=>new Promise((resolve,reject)=>{const child=fork(import.meta.filename,['--watch',JSON.stringify(hand)]);let answer;child.on('message',message=>{answer=message;});child.on('exit',()=>answer?resolve(answer):reject(new Error('A report could not be watched.')));})));
const opened=new Set(seen.flatMap(part=>part.opened)),fetched=new Map(seen.flatMap(part=>part.fetched)),problems=seen.flatMap(part=>part.problems);
if(problems.length)console.warn(`Reports with errors, still counted:\n  ${problems.join('\n  ')}`);

const {pipeline}=await createWorker(),{FS}=await pipeline.Module,everything=[],places=[];
const walk=folder=>{for(const name of FS.readdir(folder)){if(name==='.'||name==='..')continue;const full=`${folder}/${name}`,{mode,size}=FS.lstat(full);if(FS.isDir(mode)){if(!full.startsWith('/texlive/'))places.push(full);walk(full);}else if(FS.isFile(mode))everything.push({full,size});}};
// The program looks up its own place, and a few folders, outside the TeX tree.
for(const name of FS.readdir('/'))if(!['.','..','dev','proc','home','tmp'].includes(name)){if(name!=='texlive')places.push(`/${name}`);walk(`/${name}`);}
const folderOf=name=>name.slice(0,name.lastIndexOf('/')),baseOf=name=>name.slice(name.lastIndexOf('/')+1);
// Never opened by XeTeX or pdfTeX: metrics for other programs, sources, manuals, LuaTeX.
const USELESS=/\/(?:fonts\/(?:afm|source)|doc|source|tex\/(?:lualatex|luatex|optex|latex-dev|context)|texmf-var\/web2c\/luahbtex|scripts)\/|\/luaotfload|\.(?:lua|log|pl)$/;
// A package that was used brings its whole folder when that is small, so that
// another option of the same package does not cost a request.
const folders=new Map();for(const {full,size} of everything)if(full.startsWith(`${TEXMF}/tex/`))folders.set(folderOf(full),(folders.get(folderOf(full))??0)+size);
const used=new Set([...opened].filter(name=>name.startsWith(`${TEXMF}/tex/`)).map(folderOf));
const inCore=({full,size})=>opened.has(full)||!USELESS.test(full)&&(!full.startsWith(`${TEXMF}/`)||/\/web2c\/[^/]+$|\/ls-R$/.test(full)&&size<1e6||used.has(folderOf(full))&&folders.get(folderOf(full))<600e3);
const core=everything.filter(inCore),rest=everything.filter(file=>!inCore(file)&&!USELESS.test(file.full));
const contents=[...core.map(({full})=>[full,Buffer.from(FS.readFile(full))]),...[...fetched].map(([name,text])=>[name,Buffer.from(text,'base64')]),[`${REMOTE}/.misses.json`,Buffer.from(JSON.stringify([...new Set(seen.flatMap(part=>part.missed))].sort()))]].sort(([a],[b])=>a<b?-1:1);

// One file after another, not compressed here: the host compresses each piece.
const metadata=[];let at=0;for(const [name,bytes] of contents){metadata.push([name,bytes.length]);at+=bytes.length;}
const data=Buffer.concat(contents.map(([,bytes])=>bytes)),sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
await fs.writeFile(path.join(assets,'texlive-core.data'),data);
/* Runs in the TeX worker, in the place of texlive-basic.js. */
const loader=`(()=>{
const Module=BusytexPipeline,FILES=__FILES__,PLACES=${JSON.stringify(places)},SIZE=${data.length},NAME='datafile_texlive-core.data';
let bytes;
const load=async()=>{
  const url=Module.locateFile('texlive-core.data'),store=self.caches?await caches.open('tex-core-data').catch(()=>null):null,key=url+'?${sha(data).slice(0,16)}';
  const saved=await store?.match(key).catch(()=>undefined);if(saved)return new Uint8Array(await saved.arrayBuffer());
  const response=await fetch(url);if(!response.ok)throw new Error('HTTP '+response.status+': '+url);
  const parts=[],reader=response.body.getReader();let loaded=0;
  for(;;){const {done,value}=await reader.read();if(done)break;parts.push(value);loaded+=value.length;Module.setStatus?.('Downloading data... ('+loaded+'/'+SIZE+')');}
  const all=new Uint8Array(loaded);let at=0;for(const part of parts){all.set(part,at);at+=part.length;}
  if(loaded!==SIZE)throw new Error('The TeX data is incomplete.');
  if(store)(async()=>{for(const old of await store.keys())await store.delete(old);await store.put(key,new Response(all));})().catch(()=>{});
  return all;
};
Module.preRun.push(target=>{
  target.addRunDependency(NAME);
  (bytes??=load()).then(all=>{
    const made=new Set(['']);const folder=path=>{if(made.has(path))return;folder(path.slice(0,path.lastIndexOf('/')));if(!target.FS.analyzePath(path).exists)target.FS.mkdir(path);made.add(path);};
    PLACES.forEach(folder);let at=0;for(const [path,size] of FILES){const cut=path.lastIndexOf('/');folder(path.slice(0,cut));target.FS.createDataFile(path.slice(0,cut),path.slice(cut+1),all.subarray(at,at+size),true,true,true);at+=size;}
    target.removeRunDependency(NAME);
  }).catch(error=>{bytes=undefined;console.error(error);throw error;});
});
})();
`;
// The app's list of packages is read from this file as text.
const provided=[...new Set(core.filter(({full})=>full.endsWith('.sty')).map(({full})=>baseOf(full).slice(0,-4)))].sort();
await fs.writeFile(path.join(assets,'texlive-core.js'),`${provided.map(name=>`// \\ProvidesPackage{${name}}`).join('\n')}\n${loader.replace('__FILES__',()=>JSON.stringify(metadata))}`);

// What was left out, grouped by folder; large folders of fonts are cut into pieces.
await fs.mkdir(shelf,{recursive:true});
const packages=JSON.parse(await fs.readFile(path.join(root,'cloud/engine/packages.json'),'utf8')),known=JSON.parse(await fs.readFile(path.join(published,`${packages.index}.json`),'utf8'));
const names={...known.names},bundles=[...known.bundles],inside=new Set(contents.map(([name])=>baseOf(name))),groups=new Map();let left=0;
for(const {full,size} of rest){const folder=folderOf(full);let list=groups.get(folder);if(!list||list.at(-1).size>PIECE)groups.set(folder,list=[...(list??[]),{size:0,files:{}}]);list.at(-1).files[baseOf(full)]=full;list.at(-1).size+=size;left+=size;}
for(const piece of [...groups.values()].flat()){
  const fresh=Object.entries(piece.files).filter(([name])=>!inside.has(name)&&!Object.hasOwn(names,name));if(!fresh.length)continue;
  const body=JSON.stringify(Object.fromEntries(fresh.map(([name,full])=>[name,Buffer.from(FS.readFile(full)).toString('base64')]))),hash=sha(body).slice(0,24);
  await fs.writeFile(path.join(shelf,`${hash}.json`),body);const number=bundles.push(hash)-1;for(const [name] of fresh)names[name]=number;
}
/** The names a report may use for a font, from the font's own name table. */
function familyOf(bytes){
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length),tables=view.getUint16(4),found=new Set();
  for(let i=0;i<tables;i++){
    const record=12+i*16;if(bytes.toString('latin1',record,record+4)!=='name')continue;const start=view.getUint32(record+8),count=view.getUint16(start+2),text=start+view.getUint16(start+4);
    for(let j=0;j<count;j++){const at=start+6+j*12,platform=view.getUint16(at),kind=view.getUint16(at+6);if(platform===3&&[1,4,6,16].includes(kind)){const from=text+view.getUint16(at+10);found.add(Buffer.from(bytes.subarray(from,from+view.getUint16(at+8))).swap16().toString('utf16le').toLowerCase());}}
  }
  return [...found];
}
const families={};
for(const {full} of rest)if(/\.(?:otf|ttf)$/i.test(full))for(const family of familyOf(Buffer.from(FS.readFile(full))))(families[family]??=[]).push(full);
const index=JSON.stringify({bundles,names,families}),id=sha(index).slice(0,24);await fs.writeFile(path.join(shelf,`${id}.json`),index);
// That list also holds everything of the older one, so one list serves both data files.
if(publish)await fs.writeFile(path.join(root,'cloud/engine/packages.json'),JSON.stringify({...packages,core:id},null,1)+'\n');
await fs.writeFile(path.join(assets,'texlive-core.json'),JSON.stringify({index:id,files:contents.length,size:data.length,sha256:sha(data),leftOut:rest.length,shelf:path.relative(root,shelf)},null,1)+'\n');
const {gzipSync}=await import('node:zlib');
console.log(`Core: ${contents.length} files, ${(data.length/1e6).toFixed(1)} MB, ${(gzipSync(data,{level:9}).length/1e6).toFixed(1)} MB packed. Left for later: ${rest.length} files, ${(left/1e6).toFixed(0)} MB in ${bundles.length-known.bundles.length} pieces; ${Object.keys(families).length} font names.`);
process.exit(0);
