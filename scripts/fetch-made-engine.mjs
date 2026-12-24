// Puts the engine files that Aztex made itself (live preview, small TeX data) into a
// fresh checkout. They are taken from the published pieces and checked against
// cloud/engine/manifest.json, so a build never has to make them again.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {promisify} from 'node:util';
import {gunzip} from 'node:zlib';
const root=path.resolve(import.meta.dirname,'..'),folder=path.join(root,'public/core/busytex');
const {base,files}=JSON.parse(await fs.readFile(path.join(root,'cloud/engine/manifest.json'),'utf8')),unpack=promisify(gunzip);
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
async function piece(name){
  for(let attempt=1;;attempt++)try{
    const response=await fetch(`${base}/${name}.gz`);if(!response.ok)throw new Error(`HTTP ${response.status}`);
    const bytes=Buffer.from(await response.arrayBuffer());if(hash(bytes)!==name)throw new Error('Unexpected contents');return await unpack(bytes);
  }catch(error){if(attempt===4)throw new Error(`Engine piece ${name}: ${error.message}`);await new Promise(resolve=>setTimeout(resolve,attempt*2000));}
}
for(const name of ['busytex-live.wasm','texlive-core.js','texlive-core.data']){
  const file=files[name],target=path.join(folder,name);if(!file)throw new Error(`${name} is not published. Run scripts/publish-engine.mjs --deploy.`);
  if(await fs.readFile(target).then(bytes=>hash(bytes)===file.sha256,()=>false))continue;
  const bytes=Buffer.concat(await Promise.all(file.parts.map(piece)));if(hash(bytes)!==file.sha256)throw new Error(`${name}: unexpected contents`);
  await fs.writeFile(target,bytes);console.log(`Fetched ${name}`);
}
await fs.copyFile(path.join(root,'cloud/engine/live.json'),path.join(folder,'busytex-live.json'));
