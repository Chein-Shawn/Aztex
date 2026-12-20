// Optional installation of the official native CLI into this user's Aztex folder.
import {existsSync} from 'node:fs';
import {mkdir,mkdtemp,writeFile,rm,copyFile,chmod} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {findCodexBinary} from './aztex-local-ai.mjs';
const support=process.env.AZTEX_SUPPORT||path.join(os.homedir(),'Library/Application Support/Aztex');
const existing=findCodexBinary();
if(existsSync(existing)||spawnSync('/usr/bin/which',[existing],{stdio:'ignore'}).status===0){console.log('官方 Codex 已就緒 / Official Codex found.');process.exit(0);}
const architecture=process.arch==='arm64'?'aarch64':process.arch==='x64'?'x86_64':null;
if(process.platform!=='darwin'||!architecture)throw new Error('Use the official Codex installer for this system.');
async function download(url){const r=await fetch(url,{signal:AbortSignal.timeout(600000),headers:{'User-Agent':'Aztex-Local-Setup'}});if(!r.ok)throw new Error(`Official Codex download failed (${r.status}). Retry setup.`);return r;}
console.log('正在下載官方 Codex / Downloading official Codex…');
const release=await (await download('https://api.github.com/repos/openai/codex/releases/latest')).json();
const name=`codex-${architecture}-apple-darwin.tar.gz`,asset=release.assets?.find(a=>a.name===name);
if(!asset||!/^sha256:[a-f0-9]{64}$/.test(asset.digest)||!asset.browser_download_url.startsWith('https://github.com/openai/codex/releases/download/'))throw new Error('Official Codex release integrity information is unavailable. Retry later.');
const bytes=Buffer.from(await (await download(asset.browser_download_url)).arrayBuffer());
if(createHash('sha256').update(bytes).digest('hex')!==asset.digest.slice(7))throw new Error('Codex download integrity check failed.');
await mkdir(support,{recursive:true,mode:0o700});const temp=await mkdtemp(path.join(support,'codex-download.'));
try{
  const archive=path.join(temp,name);await writeFile(archive,bytes);
  const binary=`codex-${architecture}-apple-darwin`;
  const listing=spawnSync('/usr/bin/tar',['-tzf',archive],{encoding:'utf8'});
  if(listing.status!==0||listing.stdout.trim()!==binary)throw new Error('Unexpected official Codex archive layout.');
  const unpack=spawnSync('/usr/bin/tar',['-xzf',archive,'-C',temp,binary]);if(unpack.status!==0)throw new Error('Could not extract Codex.');
  const directory=path.join(support,'bin');await mkdir(directory,{recursive:true,mode:0o700});
  await copyFile(path.join(temp,binary),path.join(directory,'codex'));await chmod(path.join(directory,'codex'),0o700);
  console.log('官方 Codex 安裝完成 / Official Codex installed.');
}finally{await rm(temp,{recursive:true,force:true});}
