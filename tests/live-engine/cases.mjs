// The reports used to judge the live engine: every template, and a made-up
// report in several files. No real person's report is ever used here.
import fs from 'node:fs';
import path from 'node:path';
import {readProject,root} from './harness.mjs';

const template=(name,engine)=>({engine,files:()=>readProject(path.join(root,'templates',name))});
/** A Chinese report in seven files: contents page, chapters, equations, tables, pictures, references. */
function chapters(){
  const from=path.join(root,'templates/superconductor'),picture=name=>({path:`figures/${name}`,contents:new Uint8Array(fs.readFileSync(path.join(from,name)))});
  const topic=['緒論','理論背景','實驗方法','量測結果','討論','結論'],words='本節為測試用的合成內容，用來檢查長段落的斷行、標點擠壓與中英文混排，例如 temperature 與 magnetic susceptibility。';
  const chapter=number=>`\\chapter{${topic[number]}}\\label{ch:${number}}\n${Array.from({length:4},(_,section)=>`\\section{第 ${section+1} 個主題}\\label{s:${number}-${section}}\n${Array.from({length:4},(_,k)=>`${words.repeat(3)}參見第 \\ref{ch:${(number+k)%6}} 章與式 (\\ref{e:${number}-0})，以及文獻 \\cite{made${k%3}}。\n`).join('\n')}
\\begin{equation}\\label{e:${number}-${section}} \\chi(T)=\\frac{C_{${section}}}{T-\\theta}+\\sum_{n=1}^{${section+3}}\\int_0^{\\infty} a_n e^{-nx}\\,dx \\end{equation}
\\begin{table}[htbp]\\centering\\caption{第 ${section+1} 組數據}\\begin{tabular}{lrr}\\hline 編號 & 溫度 (K) & 訊號 \\\\ \\hline ${Array.from({length:6},(_,row)=>`${row+1} & ${77+row*number} & ${(row*1.37+section).toFixed(2)} \\\\`).join(' ')} \\hline\\end{tabular}\\end{table}
${section===1?`\\begin{figure}[htbp]\\centering\\includegraphics[width=.6\\linewidth]{figures/${number%2?'xray.png':'image_2.png'}}\\caption{示意圖 ${number}}\\end{figure}`:''}`).join('\n')}\n`;
  const main=`\\documentclass[12pt,a4paper]{report}
\\usepackage[margin=2.5cm]{geometry}
\\usepackage{amsmath,graphicx,booktabs,xeCJK}
\\setCJKmainfont[Path=fonts/,AutoFakeBold=2]{NotoSerifTC-Regular.otf}
\\input{setup}
\\usepackage{hyperref}
\\begin{document}
\\title{合成測試報告}\\author{Aztex 測試}\\date{}\\maketitle
\\tableofcontents
${topic.map((_,number)=>number%2?`\\input{chapters/c${number}}`:`\\include{chapters/c${number}}`).join('\n')}
\\bibliographystyle{unsrt}\\bibliography{made}
\\end{document}
`;
  return [{path:'main.tex',contents:main},{path:'setup.tex',contents:'% Shared settings, read by the preamble.\n\\newcommand{\\unitK}{\\,\\mathrm{K}}\n\\linespread{1.3}\n'},
    ...topic.map((_,number)=>({path:`chapters/c${number}.tex`,contents:chapter(number)})),
    {path:'made.bib',contents:[0,1,2].map(k=>`@article{made${k},title={A made-up title ${k}},author={Example, Person${k}},journal={Journal of Tests},year={${2020+k}}}`).join('\n')},
    picture('xray.png'),picture('image_2.png'),{path:'fonts/NotoSerifTC-Regular.otf',contents:new Uint8Array(fs.readFileSync(path.join(from,'fonts/NotoSerifTC-Regular.otf')))}];
}
export const CASES={
  article:template('article','pdftex'),'math-notes':template('math-notes','pdftex'),beamer:template('beamer','pdftex'),
  'article-xetex':template('article','xetex'),superconductor:template('superconductor','xetex'),
  chapters:{engine:'xetex',edit:'chapters',files:chapters},
};
/** Ten places spread over the body where someone might be typing, as [file, offset]. */
export function spots(project,files,placesIn){
  const texts=files.filter(file=>/\.tex$/.test(file.path)&&(file.path==='main.tex'?!project.edit:file.path.startsWith('chapters/')));
  const all=texts.flatMap(file=>{
    const source=file.contents,from=file.path==='main.tex'?source.indexOf('\n\\begin{document}')+17:0,end=file.path==='main.tex'?source.lastIndexOf('\n\\end{document}'):source.length;
    // On slides, type inside a slide: at the end of a finished one, before its last line.
    if(/\\documentclass\{beamer\}/.test(source))return [...source.matchAll(/\n\\end\{frame\}/g)].filter(({index})=>index>from&&index<end).map(({index})=>[file.path,index]);
    const bytes=Buffer.from(source);return placesIn(bytes,Buffer.byteLength(source.slice(0,from)),Buffer.byteLength(source.slice(0,end))).map(({at})=>[file.path,bytes.subarray(0,at).toString().length]);
  });
  return all.length?Array.from({length:10},(_,index)=>all[Math.floor((index*7%10+.5)*all.length/10)]):[['main.tex',files.find(file=>file.path==='main.tex').contents.lastIndexOf('\\end{document}')]];
}
/** The same project with each text typed at its place: [[place, text], ...]. */
export const edited=(files,typed)=>[...typed].sort((a,b)=>b[0][1]-a[0][1]).reduce((list,[[path,offset],text])=>list.map(file=>file.path!==path?file:{...file,contents:`${file.contents.slice(0,offset)}\n${text}\n${file.contents.slice(offset)}`}),files);
