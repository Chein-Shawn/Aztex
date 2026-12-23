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
// Put the faster download source in front of the worker, replacing any earlier one.
const START='/* aztex-engine-mirror:start */',END='/* aztex-engine-mirror:end */\n',workerPath='public/core/busytex/busytex_worker.js';
let worker=await fs.readFile(workerPath,'utf8');
if(worker.startsWith(START))worker=worker.slice(worker.indexOf(END)+END.length);
const manifest=JSON.parse(await fs.readFile('cloud/engine/manifest.json','utf8'));
// Pieces from another engine version would make the first compile fail oddly.
for(const [name,file] of Object.entries(manifest.files)){
  const hash=crypto.createHash('sha256').update(await fs.readFile(`public/core/busytex/${name}`)).digest('hex');
  if(hash!==file.sha256)throw new Error(`${name} differs from the published engine. Run scripts/publish-engine.mjs --deploy and commit cloud/engine/manifest.json.`);
  delete file.sha256;
}
manifest.packages=JSON.parse(await fs.readFile('cloud/engine/packages.json','utf8')).index;
await fs.writeFile(workerPath,`${START}self.AZTEX_ENGINE_MIRROR=${JSON.stringify(manifest)};\n${await fs.readFile('src/extensions/texlyre-busytex/engine-mirror.js','utf8')}${await fs.readFile('src/extensions/texlyre-busytex/package-source.js','utf8')}${END}${worker}`);
console.log('BusyTeX incremental pipeline and engine mirror ready.');
