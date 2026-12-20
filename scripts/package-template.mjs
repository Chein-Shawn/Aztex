import fs from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';
for(const template of ['superconductor','article','math-notes','beamer']){
const dir=path.resolve(`templates/${template}`);
const manifest=JSON.parse(await fs.readFile(path.join(dir,'manifest.json'),'utf8'));
const zip=new JSZip();
for(const name of [...manifest.files,'manifest.json']) zip.file(name,await fs.readFile(path.join(dir,name)));
await fs.mkdir('public/templates',{recursive:true});
await fs.mkdir('public/templates/entries',{recursive:true});
await fs.copyFile(path.join(dir,'main.tex'),`public/templates/entries/${template}.tex`);
await fs.writeFile(`public/templates/${template}.zip`,await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'}));
console.log(`${template} template archived.`);
}

await fs.cp('templates/previews','public/templates/previews',{recursive:true});
