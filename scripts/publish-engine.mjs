// Publishes the TeX engine files, in compressed pieces, to the faster host.
// Run by hand when the engine changes; the build checks that the result matches.
//   node scripts/publish-engine.mjs            prepare the pieces and the list
//   node scripts/publish-engine.mjs --deploy   also upload them to Cloudflare
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {promisify} from 'node:util';
import {gzip} from 'node:zlib';
const root=path.resolve(import.meta.dirname,'..'),source=path.join(root,'public/core/busytex'),output=path.join(root,'cloud/engine/public');
const PART=16*1024*1024,BASE=JSON.parse(await fs.readFile(path.join(root,'cloud/engine/host.json'),'utf8')).base;
const NAMES=['busytex.js','busytex.wasm','texlive-basic.js','texlive-basic.data','texlive-recommended.js','texlive-recommended.data','biber.js','biber.wasm','biber.data'];
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex'),pack=promisify(gzip);
await fs.rm(output,{recursive:true,force:true});await fs.mkdir(output,{recursive:true});
const files={};let total=0;
for(const name of NAMES){
  const bytes=await fs.readFile(path.join(source,name)),pieces=[];
  for(let offset=0;offset<bytes.length;offset+=PART)pieces.push(bytes.subarray(offset,offset+PART));
  const parts=await Promise.all(pieces.map(async piece=>{
    const packed=await pack(piece,{level:9}),hash=sha(packed);
    if(packed.length>25*1024*1024)throw new Error(`${name}: a piece is over the 25 MiB limit`);
    await fs.writeFile(path.join(output,`${hash}.gz`),packed);total+=packed.length;return hash;
  }));
  files[name]={size:bytes.length,sha256:sha(bytes),parts};
}
// Public TeX files only, addressed by their own hash, so they never change.
await fs.writeFile(path.join(output,'_headers'),'/*\n  Access-Control-Allow-Origin: *\n  Cache-Control: public, max-age=31556952, immutable\n  X-Content-Type-Options: nosniff\n');
await fs.writeFile(path.join(root,'cloud/engine/manifest.json'),JSON.stringify({base:BASE,partSize:PART,files},null,1)+'\n');
console.log(`${Object.values(files).flatMap(file=>file.parts).length} pieces, ${(total/1e6).toFixed(1)} MB`);
const packages=spawnSync(process.execPath,['scripts/pack-packages.mjs'],{cwd:root,stdio:'inherit'});if(packages.status)throw new Error('Packages were not bundled.');
// The one large template, addressed by its hash; the app checks the hash too.
const packaged=spawnSync(process.execPath,['scripts/package-template.mjs','--republish'],{cwd:root,stdio:'inherit'});if(packaged.status)throw new Error('Templates were not packaged.');
const template=await fs.readFile(path.join(root,'public/templates/superconductor.zip')),templateHash=sha(template);
if(template.length>25*1024*1024)throw new Error('The physics template is over the 25 MiB limit');
await fs.mkdir(path.join(output,'tpl'),{recursive:true});await fs.writeFile(path.join(output,'tpl',`${templateHash}.zip`),template);
await fs.writeFile(path.join(root,'cloud/engine/templates.json'),JSON.stringify({superconductor:templateHash},null,1)+'\n');
if(process.argv.includes('--deploy')){
  const result=spawnSync(process.execPath,['node_modules/wrangler/bin/wrangler.js','deploy','--config','engine/wrangler.jsonc'],{cwd:path.join(root,'cloud'),stdio:'inherit'});
  process.exitCode=result.status??1;
}
