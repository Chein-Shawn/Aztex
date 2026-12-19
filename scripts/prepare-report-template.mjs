// Local-only preparation. Source reports are never copied wholesale or uploaded.
import fs from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';
const source = process.argv[2];
if (!source) throw new Error('Pass the local source report folder');
const output = path.resolve('templates/superconductor');
await fs.mkdir(output,{recursive:true});
let tex = await fs.readFile(path.join(source,'main.tex'),'utf8');
// The user explicitly chose to retain the supplied portrait with faces already
// covered by opaque red marks. Preserve those pixels; strip metadata below.
tex = tex.replace(/\\begin\{center\}[\s\S]*?\\end\{center\}/,String.raw`\begin{center}
  \Large 組員甲、組員乙、組員丙\\
  指導老師：請填寫\\
  組別：請填寫\\
  實驗日期：請填寫
\end{center}`);
// Remove class/group labels visible in two sample photos.
tex = tex.replace(/\\includegraphics\[[^\]]*\]\{image_(?:7|11)\.png\}/g, String.raw`\fbox{\parbox[c][4cm][c]{0.85\linewidth}{\centering 樣品照片（請自行加入）}}`);
tex = tex.replace(/(2d_\{hkl\}\\sin\\theta=n\\lambda\.[\s\S]*?\\\])\s*\\end\{itemize\}/,'$1');
for (const name of ['image_7.png','image_11.png']) await fs.rm(path.join(output,name),{force:true});
tex = tex.replace(/\\setCJKmainfont[^\n]+/,String.raw`\setCJKmainfont[Path=fonts/,AutoFakeBold=2,AutoFakeSlant=0.2]{NotoSerifCJKtc-Regular.otf}`)
 .replace(/\\setCJKsansfont[^\n]+/,String.raw`\setCJKsansfont[Path=fonts/,AutoFakeBold=2]{NotoSansCJKtc-Regular.otf}`)
 .replace(/\\setCJKmonofont[^\n]+/,String.raw`\setCJKmonofont[Path=fonts/]{NotoSansMonoCJKtc-Regular.otf}`);
tex = tex.replace('\\begin{document}',String.raw`\hypersetup{pdfauthor={},pdfsubject={Anonymized educational report example}}
\begin{document}`);
if (/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|(?:[BRDbrd]\d{8})|\/Users\//.test(tex)) throw new Error('Potential identity/path found; inspect before continuing');
await fs.writeFile(path.join(output,'main.tex'),tex);
const refs = [...tex.replace(/(?<!\\)%[^\n]*/g,'').matchAll(/\\includegraphics(?:\[[^\]]*\])?\s*\{([^}]+)\}/g)].map(m=>m[1]);
function stripMetadata(data, ext) {
  if (ext === '.png') {
    const chunks=[data.subarray(0,8)];
    for(let pos=8;pos<data.length;) {
      const size=data.readUInt32BE(pos); const end=pos+12+size;
      if(end>data.length) throw new Error('Invalid PNG');
      const type=data.toString('ascii',pos+4,pos+8);
      if(!['tEXt','iTXt','zTXt','eXIf','tIME'].includes(type)) chunks.push(data.subarray(pos,end));
      pos=end;
    }
    return Buffer.concat(chunks);
  }
  if (ext === '.jpg' || ext === '.jpeg') {
    const chunks=[data.subarray(0,2)]; let pos=2;
    while(pos<data.length) {
      if(data[pos]!==255) throw new Error('Invalid JPEG marker');
      const marker=data[pos+1];
      if(marker===0xda || marker===0xd9) { chunks.push(data.subarray(pos)); break; }
      const end=pos+2+data.readUInt16BE(pos+2);
      if(![0xe1,0xed,0xfe].includes(marker)) chunks.push(data.subarray(pos,end));
      pos=end;
    }
    return Buffer.concat(chunks);
  }
  return data;
}
const files=['main.tex','refer.bib'];
let bib = await fs.readFile(path.join(source,'refer.bib'),'utf8');
// BibTeX author lists use 'and', not an unescaped alignment ampersand.
bib = bib.replace('Ilg, P., & Kröger, M.','Ilg, P. and Kröger, M.');
await fs.writeFile(path.join(output,'refer.bib'),bib);
for(const ref of new Set(refs)) {
  let filename=ref;
  if(!path.extname(filename)) {
    filename = (await fs.readdir(source)).find(name=>path.parse(name).name===ref);
  }
  if(!filename || path.basename(filename)!==filename) throw new Error(`Missing/unsafe figure: ${ref}`);
  await fs.writeFile(path.join(output,filename),stripMetadata(await fs.readFile(path.join(source,filename)),path.extname(filename).toLowerCase()));
  files.push(filename);
}
await fs.writeFile(path.join(output,'TEMPLATE-NOTES.txt'), 'Report example supplied by the user. The cover portrait with faces already covered by opaque red marks is retained at the user\'s explicit request. Group identifiers and experiment dates replaced by placeholders. Two sample photos with class/group labels replaced by neutral LaTeX placeholders. Image EXIF/text metadata removed losslessly. Original PDF, logs, aux/synctex and unused files excluded. One unmatched itemize terminator repaired for compilation. Scientific content is retained as an example, not independently validated. Fill in your own results before submitting.\n');
files.push('TEMPLATE-NOTES.txt');
await fs.writeFile(path.join(output,'manifest.json'),JSON.stringify({name:'高溫超導與交流磁化率實驗',engine:'xetex',files:[...files,'fonts/NotoSerifCJKtc-Regular.otf','fonts/NotoSansCJKtc-Regular.otf','fonts/NotoSansMonoCJKtc-Regular.otf','fonts/OFL.txt']},null,2));
const qa=path.resolve('public/__qa');
await fs.mkdir(qa,{recursive:true});
const imgs=files.filter(name=>/\.(png|jpe?g)$/i.test(name));
await fs.cp(output,path.join(qa,'figures'),{recursive:true});
await fs.writeFile(path.join(qa,'figures.html'),`<!doctype html><meta charset="utf-8"><style>body{font:14px system-ui;max-width:1400px;margin:auto}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}figure{margin:0;padding:12px;border:1px solid #ddd}img{width:100%;height:240px;object-fit:contain}</style><h1>Local privacy review — report figures</h1><div class="grid">${imgs.map(name=>`<figure><img src="figures/${encodeURIComponent(name)}"><figcaption>${name}</figcaption></figure>`).join('')}</div>`);
console.log(`Prepared ${files.length} sanitized project files. Figure review is local-only; fonts and archive are prepared separately.`);
