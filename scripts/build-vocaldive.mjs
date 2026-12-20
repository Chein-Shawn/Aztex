// Reproducible VocalDive Lab build; AGPL-3.0-or-later.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import JSZip from 'jszip';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
function run(args) {
  const result = spawnSync(process.execPath, args, {cwd: root, stdio:'inherit'});
  if (result.status !== 0) throw new Error(`Build step failed: ${args.join(' ')}`);
}
run(['--import','tsx','scripts/generate-configs.ts']);
run(['--import','tsx','scripts/update-sw-version.js']);
run(['--import','tsx','scripts/generate-plugins-index.js']);
run(['scripts/package-template.mjs']);
run(['scripts/package-local-ai.mjs']);
await fs.mkdir(path.join(root,'public','downloads'),{recursive:true});
await fs.copyFile(path.join(root,'local-ai','bridge.mjs'),path.join(root,'public','downloads','aztex-local-ai.mjs'));
await fs.copyFile(path.join(root,'local-ai','README.md'),path.join(root,'public','downloads','LOCAL-AI.md'));
// The browser extension ships as a zip the reader loads unpacked in Chrome.
{
  const extension=new JSZip();
  const walk=async(dir,prefix='')=>{
    for(const entry of await fs.readdir(path.join(root,'extension',dir),{withFileTypes:true})) {
      const relative=prefix?`${prefix}/${entry.name}`:entry.name;
      if(entry.isDirectory())await walk(path.join(dir,entry.name),relative);
      else extension.file(relative,await fs.readFile(path.join(root,'extension',dir,entry.name)));
    }
  };
  await walk('.');
  await fs.writeFile(path.join(root,'public','downloads','aztex-ai-extension.zip'),await extension.generateAsync({type:'nodebuffer',compression:'DEFLATE'}));
}
run(['scripts/setup-assets.cjs']);
run(['scripts/patch-busytex.mjs']);
run(['node_modules/typescript/bin/tsc','--noEmit']);
run(['node_modules/vite/bin/vite.js','build']);
// These standalone graphical editors are not enabled in the Lab plugin config.
// Keep all TeX engines/packages, including TikZ support inside LaTeX itself.
for (const name of ['tikz-editor']) {
  await fs.rm(path.join(root,'dist','core',name), {recursive:true,force:true,maxRetries:3,retryDelay:100});
}
await fs.rm(path.join(root,'dist','__qa'), {recursive:true,force:true});
// The optional Extra preload is replaced by on-demand package downloads.
for (const name of ['texlive-extra.data','texlive-extra.js','texlive-extra.js.providespackage.txt','texlive-extra.profile','texlive-extra.txt']) {
  await fs.rm(path.join(root,'dist','core','busytex',name),{force:true});
}
const zip = new JSZip();
const tracked = spawnSync('git',['ls-files','--cached','--others','--exclude-standard','-z'], {cwd:root,encoding:'utf8'});
if (tracked.status !== 0) throw new Error('Cannot enumerate corresponding source');
for (const name of tracked.stdout.split('\0').filter(Boolean)) {
  if (name.startsWith('../') || name.startsWith('dist/') || name.startsWith('public/templates/')) continue;
  const full = path.join(root,name);
  if ((await fs.stat(full)).isFile()) zip.file(name,await fs.readFile(full));
}
await fs.writeFile(path.join(root,'dist','source.zip'), await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'}));
const sourceCommit=spawnSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).stdout.trim();
await fs.writeFile(path.join(root,'dist','version.json'),JSON.stringify({sourceCommit,builtAt:new Date().toISOString(),storage:'user-owned',aiInference:'user-owned'},null,2)+'\n');
console.log('Aztex ready in dist/ (corresponding source included).');
