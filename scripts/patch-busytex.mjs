// Reproducible patch to shipped AGPL BusyTeX; fail on an incompatible upstream update.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
const target='public/core/busytex/busytex_pipeline.js';
let source=await fs.readFile(target,'utf8');
if(!source.includes('Aztex incremental pipeline v1')){
  const replace=(before,after)=>{if(!source.includes(before))throw new Error('BusyTeX changed; review the incremental patch before building.');source=source.replace(before,after);};
  replace("            'rerunfilecheck',","            'Package rerunfilecheck Warning:',");
  replace("            'There were undefined references',","            // Persistently missing references do not converge by repeating TeX.");
  replace('        if (exit_code == 0 && bibtex) {',`        const aztexBibSignature = files.filter(f => /\\.bib$/i.test(f.path)).map(f => f.path + ':' + (typeof f.contents === 'string' ? f.contents : new TextDecoder().decode(f.contents))).join('\\n') + '\\n' + this.read_all_text(FS, aux_path).split('\\n').filter(line => /^\\\\(?:citation|bibdata|bibstyle)\\b/.test(line)).join('\\n');
        if (bibtex && this._aztexBibSignature === aztexBibSignature && FS.analyzePath(bbl_path).exists) bibtex = false;
        if (exit_code == 0 && bibtex) {`);
  replace('        const makeindex_enabled =',`        if (exit_code === 0 && aztexBibSignature.length < 4 * 1024 * 1024) this._aztexBibSignature = aztexBibSignature;
        const makeindex_enabled =`);
  replace('            if (rerun_enabled) {','            if (rerun_enabled && (bibtex || makeindex_active || this._needs_rerun(last_log))) {');
  source+='\n'+await fs.readFile('src/extensions/texlyre-busytex/incremental-pipeline.js','utf8');
  await fs.writeFile(target,source);
}
// Always carry the present version of our own part, also over an earlier patch.
{
  const start=source.indexOf('/* Aztex incremental pipeline v1.');
  if(start<0)throw new Error('The incremental pipeline is missing.');
  source=source.slice(0,start)+await fs.readFile('src/extensions/texlyre-busytex/incremental-pipeline.js','utf8');
}
// One mistake must not cost the rest of the report. Stopping there also skipped
// \\bibliography at the end of the file, which left every citation as [?].
if(source.includes("'--halt-on-error'")){
  source=source.replaceAll(" '--halt-on-error',",'');
  for(const message of ["'! Undefined control sequence.', ","'undefined old font command'"]){
    if(!source.includes(message))throw new Error('BusyTeX changed; review the error handling patch before building.');
    source=source.replace(message,'');
  }
  if(source.includes('halt-on-error'))throw new Error('BusyTeX changed; review the error handling patch before building.');
}
await fs.writeFile(target,source);
if(!source.includes('aztexImportScript')){
  const before='return Promise.resolve(self.importScripts(src));';
  if(!source.includes(before))throw new Error('BusyTeX changed; review the engine mirror patch before building.');
  source=source.replace(before,'return self.aztexImportScript ? self.aztexImportScript(src) : Promise.resolve(self.importScripts(src));');
  await fs.writeFile(target,source);
}
// The default squeezes pictures as hard as possible: half a minute for a report
// with large photos, against four seconds here for a file about a fifth larger.
if(!source.includes("['xdvipdfmx', '-z', '2']")){
  const before="['xdvipdfmx'].concat(verbose_args_for('xdvipdfmx'))";
  if(!source.includes(before))throw new Error('BusyTeX changed; review the PDF compression patch before building.');
  source=source.replace(before,"['xdvipdfmx', '-z', '2'].concat(verbose_args_for('xdvipdfmx'))");
  await fs.writeFile(target,source);
}
// Live preview needs to see the engine's file reads and to reach its memory.
if(!source.includes('aztexLiveImports')){
  const before="WebAssembly.instantiate(wasm_module, imports).then(output => successCallback(WebAssembly.compileStreaming ? output : output.instance))";
  if(!source.includes(before))throw new Error('BusyTeX changed; review the live engine patch before building.');
  source=source.replace(before,`WebAssembly.instantiate(wasm_module, self.aztexLiveImports ? self.aztexLiveImports(Module, imports) : imports).then(output => { const instance = output.instance ?? output; self.aztexLiveInstance?.(Module, instance); successCallback(instance); })`);
}
// The live engine follows the pipeline; always carry its present version. Without
// busytex-live.wasm (scripts/build-live-engine.mjs) it stays idle.
{
  const LIVE='/* aztex-live-engine:start */',at=source.indexOf(LIVE);if(at>=0)source=source.slice(0,at).trimEnd();
  const notes=await fs.readFile('public/core/busytex/busytex-live.json','utf8').then(JSON.parse).catch(()=>null);
  const engine=crypto.createHash('sha256').update(await fs.readFile('public/core/busytex/busytex.wasm')).digest('hex');
  if(notes&&notes.engine!==engine)throw new Error('busytex-live.wasm belongs to another engine. Run scripts/build-live-engine.mjs.');
  source+=`\n\n${LIVE}\nself.AZTEX_LIVE_ENGINE=${JSON.stringify(notes&&{heapTop:notes.heapTop,rewritten:notes.rewritten})};\n${await fs.readFile('src/extensions/texlyre-busytex/live-engine.js','utf8')}`;
  await fs.writeFile(target,source);
}
// Put the faster download source in front of the worker, replacing any earlier one.
const START='/* aztex-engine-mirror:start */',END='/* aztex-engine-mirror:end */\n',workerPath='public/core/busytex/busytex_worker.js';
let worker=await fs.readFile(workerPath,'utf8');
if(worker.startsWith(START))worker=worker.slice(worker.indexOf(END)+END.length);
const manifest=JSON.parse(await fs.readFile('cloud/engine/manifest.json','utf8'));
// A self-hosted build serves everything itself: the engine whole, and the package
// bundles from the site's own engine/ folder (seen from the worker's folder).
if(process.env.VITE_AZTEX_SELF_HOSTED==='1'){manifest.base='../../engine';manifest.files={};}
// Pieces from another engine version would make the first compile fail oddly.
// Files made by our own scripts may be missing here; then they are not offered.
const MADE=new Set(['busytex-live.wasm','texlive-core.js','texlive-core.data']);
for(const [name,file] of Object.entries(manifest.files)){
  if(MADE.has(name)&&!await fs.access(`public/core/busytex/${name}`).then(()=>true,()=>false)){delete manifest.files[name];continue;}
  const hash=crypto.createHash('sha256').update(await fs.readFile(`public/core/busytex/${name}`)).digest('hex');
  if(hash!==file.sha256)throw new Error(`${name} differs from the published engine. Run scripts/publish-engine.mjs --deploy and commit cloud/engine/manifest.json.`);
  delete file.sha256;
}
const lists=JSON.parse(await fs.readFile('cloud/engine/packages.json','utf8'));manifest.packages=lists.core??lists.index;
await fs.writeFile(workerPath,`${START}self.AZTEX_ENGINE_MIRROR=${JSON.stringify(manifest)};\n${await fs.readFile('src/extensions/texlyre-busytex/engine-mirror.js','utf8')}${await fs.readFile('src/extensions/texlyre-busytex/package-source.js','utf8')}${END}${worker}`);
console.log('BusyTeX incremental pipeline and engine mirror ready.');
