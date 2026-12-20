import fs from 'node:fs/promises';
import JSZip from 'jszip';
await fs.mkdir('public/downloads',{recursive:true});
const zip=new JSZip();
for(const [source,target] of [['Start-Aztex.command','Start-Aztex.command'],['prepare-codex.mjs','prepare-codex.mjs'],['bridge.mjs','aztex-local-ai.mjs'],['README.md','LOCAL-AI.md']]){
  zip.file(target,await fs.readFile(`local-ai/${source}`),{unixPermissions:source.endsWith('.command')?0o100755:0o100644});
}
await fs.writeFile('public/downloads/aztex-mac-setup.zip',await zip.generateAsync({type:'nodebuffer',platform:'UNIX',compression:'DEFLATE'}));
console.log('Mac local AI setup package ready.');
