// Compiles small reports, each broken on purpose in one way, with the real engine and
// keeps what the compiler said. tests/unit/reportProblems.test.ts reads the result.
// Usage: node --no-warnings scripts/dev/broken-reports.mjs
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),assets=path.resolve('public/core/busytex');
export async function engine(){
  const quiet={log(){},warn(){},error(){}};
  const box=vm.createContext({console:quiet,process,require,Buffer,WebAssembly,Response,URL,TextEncoder,TextDecoder,ArrayBuffer,Uint8Array,Uint32Array,Int32Array,setTimeout,clearTimeout,setInterval,clearInterval,performance,__dirname:assets,__filename:path.join(assets,'busytex.js')});
  box.self=box;box.fetch=async url=>new Response(fs.readFileSync(String(url)),{headers:{'Content-Type':String(url).endsWith('.wasm')?'application/wasm':'application/octet-stream'}});
  const load=async file=>vm.runInContext(fs.readFileSync(file,'utf8'),box,{filename:file});await load(path.join(assets,'busytex_pipeline.js'));
  const packages=['basic','recommended'].map(name=>path.join(assets,`texlive-${name}.js`));
  const pipeline=new box.BusytexPipeline(path.join(assets,'busytex.js'),path.join(assets,'busytex.wasm'),packages,packages,[],()=>{},()=>{},true,load);
  await pipeline.on_initialized_promise;return pipeline;
}
const head='\\documentclass{article}\n\\usepackage{graphicx}\n\\usepackage{amsmath}\n',body=(text,preamble='')=>`${head}${preamble}\\begin{document}\n${text}\n\\end{document}\n`;
const refs='@article{smith2020,\n  author={Smith, John},\n  title={A Title},\n  journal={Journal},\n  year={2020}\n}\n@article{chen2021,\n  author={Chen, Amy},\n  title={Another},\n  year={2021}\n}\n';
export const REPORTS={
  'citation-typo':{'main.tex':body('As shown before~\\cite{smith2020}.\n\nAnd again~\\cite{smth2020}.\n\nTwice~\\cite{smth2020,chen2021}.\n\\bibliographystyle{plain}\n\\bibliography{refs}'),'refs.bib':refs},
  'bibliography-name':{'main.tex':body('As shown~\\cite{smith2020}.\n\\bibliographystyle{plain}\n\\bibliography{reference}'),'refs.bib':refs},
  'bibliography-syntax':{'main.tex':body('As shown~\\cite{smith2020}.\n\\bibliographystyle{plain}\n\\bibliography{refs}'),'refs.bib':refs.replace('title={A Title},','title={A Title}')},
  'end-twice':{'main.tex':body('First part.\n\\end{document}\n\nSecond part that never appears.')},
  'image-missing':{'main.tex':body('\\begin{figure}[ht]\n\\centering\n\\includegraphics[width=5cm]{image3.png}\n\\caption{A plot}\n\\end{figure}\nText.')},
  'reference-undefined':{'main.tex':body('See Figure~\\ref{fig:plot} and \\eqref{eq:one}.\n\nSee Figure~\\ref{fig:plot} again.\n\\begin{equation}\\label{eq:two}a=b\\end{equation}')},
  'label-twice':{'main.tex':body('\\section{A}\\label{sec:a}\nText.\n\\section{B}\\label{sec:a}\nSee \\ref{sec:a}.')},
  'command-typo':{'main.tex':body('Some \\textbold{bold} text.\n\nThen $\\alhpa$ here.')},
  'package-missing':{'main.tex':body('\\begin{tabular}{l}\\toprule a\\\\\\bottomrule\\end{tabular}')},
  'package-unknown':{'main.tex':body('Text.','\\usepackage{nosuchpackage}\n')},
  'environment-mismatch':{'main.tex':body('\\begin{itemize}\n\\item one\n\\end{enumerate}\nAfter.')},
  'math-outside':{'main.tex':body('The value a_1 is large.\n\nNext paragraph.')},
  'brace-open':{'main.tex':body('Some \\textbf{bold text.\n\nNext paragraph.\n\nLast.')},
  'item-missing':{'main.tex':body('\\begin{itemize}\ntext without item\n\\end{itemize}')},
  'wide-line':{'main.tex':body('Lorem ipsum dolor sit amet.\n\nPneumonoultramicroscopicsilicovolcanoconiosispneumonoultramicroscopicsilicovolcanoconiosispneumonoultramicroscopicsilicovolcano.\n\nEnd.')},
  'character-missing':{'main.tex':body('Plain text.\n\nChinese 量測 here.\n\nMore 量測結果.')},
  'include-missing':{'main.tex':body('\\input{sections/method}\nText.')},
  'error-in-include':{'main.tex':body('\\input{sections/method}\nText.'),'sections/method.tex':'\\section{Method}\nFine line.\n\nBad \\undefinedthing here.\n\nSee \\ref{nowhere}.\n'},
  'alignment':{'main.tex':body('\\begin{tabular}{ll}\na & b & c\\\\\nd & e\\\\\n\\end{tabular}')},
  'document-open':{'main.tex':`${head}\\begin{document}\nText without an end.\n`},
  'clean':{'main.tex':body('All is well.')},
};
if(process.argv[1]===import.meta.filename){
  const pipeline=await engine(),out={};
  for(const [name,files]of Object.entries(REPORTS))for(const driver of name==='character-missing'?['xetex_bibtex8_dvipdfmx']:['pdftex_bibtex8']){
    const list=Object.entries(files).map(([path,contents])=>({path,contents})),started=Date.now();
    const result=await pipeline.compile(list,'main.tex',true,null,true,true,'silent',driver,[]);
    out[name]={files,status:result.exit_code,pdf:Boolean(result.pdf?.length),log:result.log};console.log(name,result.exit_code,`${Date.now()-started} ms`,result.log.length);
  }
  fs.writeFileSync('tests/fixtures/broken-reports/reports.json',JSON.stringify(out,null,1)+'\n');process.exit(0);
}
