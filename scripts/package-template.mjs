import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import JSZip from 'jszip';
// A fixed date gives the same archive, and the same hash, on every machine.
const date=new Date('2026-01-01T00:00:00Z'),published=JSON.parse(await fs.readFile('cloud/engine/templates.json','utf8').catch(()=>'{}'));
// Git may change line endings between machines; the archive must not follow.
const read=async file=>{const bytes=await fs.readFile(file);return /\.(tex|bib|sty|cls|txt|json)$/i.test(file)?Buffer.from(bytes.toString('utf8').replaceAll('\r\n','\n')):bytes;};
for(const template of ['superconductor','article','math-notes','beamer']){
const dir=path.resolve(`templates/${template}`);
const manifest=JSON.parse(await fs.readFile(path.join(dir,'manifest.json'),'utf8'));
const zip=new JSZip();
for(const name of [...manifest.files,'manifest.json']) zip.file(name,await read(path.join(dir,name)),{date,createFolders:false});
await fs.mkdir('public/templates',{recursive:true});
await fs.mkdir('public/templates/entries',{recursive:true});
await fs.copyFile(path.join(dir,'main.tex'),`public/templates/entries/${template}.tex`);
const archive=await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'});
await fs.writeFile(`public/templates/${template}.zip`,archive);
if(published[template]&&published[template]!==crypto.createHash('sha256').update(archive).digest('hex')&&!process.argv.includes('--republish'))throw new Error(`The ${template} template differs from the published one. Run scripts/publish-engine.mjs --deploy and commit cloud/engine/templates.json.`);
console.log(`${template} template archived.`);
}

await fs.cp('templates/previews','public/templates/previews',{recursive:true});
