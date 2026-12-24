// Bundles LaTeX packages that are not preloaded, one file per package folder,
// so that using a package costs one request instead of one per file.
//   node scripts/pack-packages.mjs     then deploy with publish-engine.mjs
// Sources: the full TeX Live data already downloaded for the app, and, for the
// few folders it lacks, the same public TeX Live service the engine falls back to.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import {createRequire} from 'node:module';
const root=path.resolve(import.meta.dirname,'..'),assets=path.join(root,'public/core/busytex'),output=path.join(root,'cloud/engine/public/pkg');
const REMOTE='https://texlive2026.texlyre.org/26/',LIMIT=9*1024*1024;
const MISSING={
  revtex:['revtex4-2.cls','aps4-2.rtx','aps10pt4-2.rtx','aps11pt4-2.rtx','aps12pt4-2.rtx','apsrmp4-2.rtx','aip4-2.rtx','sor4-2.rtx','revsymb4-2.sty','ltxutil.sty','ltxgrid.sty','ltxdocext.sty','ltxfront.sty'],
  xecjk:['xeCJK.sty','xeCJK.cfg','xeCJKfntef.sty','CJKfntef.sty','xeCJK-listings.sty','xunicode-addon.sty','xunicode-extra.def','ctexhook.sty'],
  ctex:['ctex.sty','ctexart.cls','ctexrep.cls','ctexbook.cls','ctexbeamer.cls','ctexcap.sty','ctexsize.sty','ctexheading.sty','ctexpatch.sty','ctexopts.cfg','ctex-engine-xetex.def','ctex-engine-luatex.def','ctex-engine-pdftex.def','ctex-fontset-fandol.def','ctex-fontset-mac.def','ctex-fontset-macnew.def','ctex-fontset-windows.def','ctex-fontset-ubuntu.def','ctex-heading-article.def','ctex-heading-book.def','ctex-heading-report.def','ctex-heading-beamer.def','ctex-name-gbk.cfg','ctex-name-utf8.cfg','ctex-scheme-chinese.def','ctex-scheme-plain.def','ctex-scheme-chinese-article.def','ctex-scheme-chinese-book.def','ctex-scheme-chinese-report.def','ctex-scheme-chinese-beamer.def','ctex-scheme-plain-article.def','ctex-scheme-plain-book.def','ctex-scheme-plain-report.def','ctex-scheme-plain-beamer.def','zhnumber.sty','zhnumber-utf8.cfg','zhwindowsfonts.tex','zhlineskip.sty'],
  ieeetran:['IEEEtran.cls'],elsarticle:['elsarticle.cls'],acmart:['acmart.cls'],
  silence:['silence.sty'],xurl:['xurl.sty'],placeins:['placeins.sty'],
};
// Languages for babel, one bundle per babel package, with the files its languages
// read in turn. A name without an ending is an .ldf file. The .ldf and .dfu names
// here and in package-source.js must agree; tests/unit/packageSource.test.ts checks it.
const LANGUAGES={
  albanian:'albanian',
  arabi:'arabic farsi arabicore.sty arabicfnt.sty arabnovowel.sty arabiftoday.sty farsifnt.sty arabic.cfg cp1256.def laeenc.def laecmr.fd lfeenc.def lfecmr.fd lfenazli.fd',
  azerbaijani:'azerbaijani',
  basque:'basque',
  belarusian:'belarusian',
  bosnian:'bosnian',
  breton:'breton',
  bulgarian:'bulgarian',
  catalan:'catalan',
  croatian:'croatian',
  cyrillic:'t2aenc.def t2benc.def t2cenc.def x2enc.def ot2enc.def lcyenc.def t2acmr.fd',
  czech:'czech',
  danish:'danish',
  dutch:'dutch afrikaans',
  esperanto:'esperanto',
  estonian:'estonian',
  finnish:'finnish',
  french:'french francais frenchb acadian canadien french3',
  friulan:'friulan',
  galician:'galician',
  georgian:'georgian georgiancaps.tex',
  german:'german germanb ngerman ngermanb austrian naustrian swissgerman nswissgerman babel-german.def',
  greek:'greek lgrenc.def lgrenc.dfu greek-fontenc.def tuenc-greek.def lgrcmr.fd',
  hebrew:'hebrew rlbabel.def nhe8enc.def nhe8enc.dfu nhe8cmr.fd',
  hindi:'hindi devanagari.sty udn.fd',
  hungarian:'magyar',
  ibycus:'ibycus lgienc.def lgifib.fd',
  icelandic:'icelandic',
  indonesian:'indonesian bahasa bahasai indon',
  interlingua:'interlingua',
  irish:'irish',
  italian:'italian',
  japanese:'japanese',
  kurmanji:'kurmanji',
  latin:'latin classicallatin classiclatin ecclesiasticlatin medievallatin ecclesiasticallatin',
  latvian:'latvian',
  lithuanian:'lithuanian',
  macedonian:'macedonian',
  malay:'malay bahasam melayu meyalu',
  mongolian:'mongolian',
  norsk:'norsk norwegian nynorsk',
  occitan:'occitan',
  piedmontese:'piedmontese',
  polish:'polish',
  portuges:'portuges portuguese brazil brazilian',
  romanian:'romanian',
  romansh:'romansh',
  russian:'russianb',
  samin:'samin northernsami',
  scottish:'scottish scottishgaelic',
  serbian:'serbian',
  serbianc:'serbianc',
  slovak:'slovak',
  slovenian:'slovene slovenian',
  sorbian:'lsorbian usorbian',
  spanish:'spanish',
  swedish:'swedish',
  thai:'thai lthenc.def lthnorasi.fd',
  turkish:'turkish',
  turkmen:'turkmen',
  ukrainian:'ukraineb',
  vietnamese:'vietnamese t5enc.def t5enc.dfu t5cmr.fd',
  welsh:'welsh',
};
for(const [name,files] of Object.entries(LANGUAGES))MISSING[`babel-${name}`]=files.split(' ').map(file=>file.includes('.')?file:`${file}.ldf`);
const quiet={log(){},warn(){},error(){}};
const box=vm.createContext({console:quiet,process,require:createRequire(import.meta.url),Buffer,WebAssembly,Response,URL,TextEncoder,TextDecoder,ArrayBuffer,Uint8Array,Uint32Array,Int32Array,setTimeout,clearTimeout,setInterval,clearInterval,performance,__dirname:assets,__filename:path.join(assets,'busytex.js')});
box.self=box;box.fetch=async url=>new Response(await fs.readFile(String(url)),{headers:{'Content-Type':String(url).endsWith('.wasm')?'application/wasm':'application/octet-stream'}});
const load=async file=>{vm.runInContext(await fs.readFile(file,'utf8'),box,{filename:file});};
await load(path.join(assets,'busytex_pipeline.js'));
const pipeline=new box.BusytexPipeline(path.join(assets,'busytex.js'),path.join(assets,'busytex.wasm'),[],[path.join(assets,'texlive-extra.js')],[],()=>{},()=>{},true,load);
await pipeline.on_initialized_promise;const {FS}=await pipeline.Module;
const listed=async name=>new Set((await fs.readFile(path.join(assets,`texlive-${name}.js`),'utf8')).match(/"filename":\s*"[^"]+"/g).map(line=>line.slice(0,-1).split('/').pop()));
const have=new Set([...await listed('basic'),...await listed('recommended')]);
const bundles=new Map(),TREES=['latex','generic','xelatex','lualatex','luatex','plain'];
const walk=(folder,visit)=>{for(const name of FS.readdir(folder)){if(name==='.'||name==='..')continue;const full=`${folder}/${name}`;if(FS.isDir(FS.stat(full).mode))walk(full,visit);else visit(name,full);}};
for(const tree of TREES){
  const base=`/texlive/texmf-dist/tex/${tree}`;if(!FS.analyzePath(base).exists)continue;
  for(const folder of FS.readdir(base)){
    const at=`${base}/${folder}`;if(folder.startsWith('.')||!FS.isDir(FS.stat(at).mode))continue;
    const files={};walk(at,(name,full)=>{if(!have.has(name))files[name]=Buffer.from(FS.readFile(full));});
    if(Object.keys(files).length)bundles.set(`${tree}/${folder}`,files);
  }
}
// Fonts and bibliography styles are grouped the same way, one level deeper.
for(const tree of ['fonts/tfm','fonts/vf','fonts/type1','fonts/enc','fonts/sfd','bibtex/bst']){
  const base=`/texlive/texmf-dist/${tree}`;if(!FS.analyzePath(base).exists)continue;const groups=new Map();
  walk(base,(name,full)=>{if(have.has(name))return;const group=full.slice(base.length+1).split('/').slice(0,-1).join('/')||'other';if(!groups.has(group))groups.set(group,{});groups.get(group)[name]=Buffer.from(FS.readFile(full));});
  for(const [group,files] of groups)bundles.set(`${tree}/${group}`,files);
}
const absent=[];
for(const [folder,names] of Object.entries(MISSING)){
  const files={};
  await Promise.all(names.map(async name=>{if(have.has(name)||[...bundles.values()].some(bundle=>Object.hasOwn(bundle,name)))return;const response=await fetch(REMOTE+name);if(response.ok)files[name]=Buffer.from(await response.arrayBuffer());else absent.push(name);}));
  if(Object.keys(files).length)bundles.set(`added/${folder}`,files);
}
await fs.rm(output,{recursive:true,force:true});await fs.mkdir(output,{recursive:true});
const names={},hashes=[],skipped=[];let total=0,largest=0;
for(const [folder,files] of [...bundles].sort(([a],[b])=>a<b?-1:1)){
  const size=Object.values(files).reduce((sum,bytes)=>sum+bytes.length,0);if(size>LIMIT){skipped.push(`${folder} ${(size/1e6).toFixed(1)}MB`);continue;}
  const body=JSON.stringify(Object.fromEntries(Object.entries(files).sort(([a],[b])=>a<b?-1:1).map(([name,bytes])=>[name,bytes.toString('base64')])));
  const hash=crypto.createHash('sha256').update(body).digest('hex').slice(0,24);await fs.writeFile(path.join(output,`${hash}.json`),body);
  total+=body.length;largest=Math.max(largest,body.length);const index=hashes.push(hash)-1;
  for(const name of Object.keys(files))names[name]??=index;
}
const index=JSON.stringify({bundles:hashes,names}),id=crypto.createHash('sha256').update(index).digest('hex').slice(0,24);
await fs.writeFile(path.join(output,`${id}.json`),index);
await fs.writeFile(path.join(root,'cloud/engine/packages.json'),JSON.stringify({index:id,packages:hashes.length,files:Object.keys(names).length},null,1)+'\n');
console.log(`${hashes.length} packages, ${Object.keys(names).length} files, ${(total/1e6).toFixed(0)} MB; index ${(index.length/1e3).toFixed(0)} kB; largest ${(largest/1e6).toFixed(1)} MB`);
if(skipped.length)console.log('Left out, too large:',skipped.join(', '));if(absent.length)console.log('Not found:',absent.join(', '));
process.exit(0);
