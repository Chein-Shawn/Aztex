// Rule-based LaTeX repairs that need no AI account, no download and no network.
// Covers the compile failures that are mechanically decidable; anything else is
// left to the user's own AI tool.
import {t} from '@/i18n';
import {bibliographyKeys,citing,cleanPath,diagnose,documentEnds,escapeRegExp,isImage,mainSource,withoutComment,type Problem} from './reportDoctor';
import {addChange,toEdits,viewChange,type Change} from './sourceChanges';

export interface QuickFixEdit {path:string;base:string;content:string;}
export interface QuickFix {path:string;line:number;reason:string;}
export interface QuickFixResult {fixes:QuickFix[];edits:QuickFixEdit[];changes:Change[];/** Keys of the problems these repair. */repaired:Set<string>;}

// Commands and environments whose missing package is unambiguous.
export const PACKAGE_FOR_NAME:Record<string,string>={
  includegraphics:'graphicx',graphicspath:'graphicx',rotatebox:'graphicx',scalebox:'graphicx',
  toprule:'booktabs',midrule:'booktabs',bottomrule:'booktabs',cmidrule:'booktabs',
  text:'amsmath',dfrac:'amsmath',align:'amsmath','align*':'amsmath',gather:'amsmath','gather*':'amsmath',
  equation:'amsmath','equation*':'amsmath',split:'amsmath',cases:'amsmath',substack:'amsmath',
  mathbb:'amssymb',mathfrak:'amssymb',checkmark:'amssymb',therefore:'amssymb',
  href:'hyperref',url:'hyperref',hyperref:'hyperref',
  textcolor:'xcolor',colorbox:'xcolor',definecolor:'xcolor',
  multirow:'multirow',multicolumn:'',
  SI:'siunitx',si:'siunitx',num:'siunitx',qty:'siunitx',unit:'siunitx',
  subfloat:'subfig',
  lstlisting:'listings',lstinputlisting:'listings',lstset:'listings',
  tabularx:'tabularx',longtable:'longtable',makecell:'makecell',
  FloatBarrier:'placeins',includepdf:'pdfpages',
  algorithm:'algorithm',algorithmic:'algpseudocode',
  bm:'bm',ul:'soul',sout:'ulem',
  tikzpicture:'tikz',pgfplots:'pgfplots',
  caption:'',subcaption:'subcaption',
  adjustbox:'adjustbox',enumerate:'',itemize:'',
  frame:'',
  CJK:'CJKutf8',
  qquad:'',
};

const KNOWN_TYPO:Record<string,string>={
  begining:'beginning',documentclas:'documentclass',usepacakge:'usepackage',usepackges:'usepackage',
  includegrpahics:'includegraphics',includegraphic:'includegraphics',
  textbf:'textbf',section:'section',
};

// Commands most reports use, so a typo is recognised even when the right
// spelling appears nowhere else in the document.
const COMMON='textbf textit texttt textrm emph underline section subsection subsubsection paragraph caption label centering includegraphics usepackage begin end item footnote cite ref eqref frac sqrt sum int prod partial infty cdot times approx equiv leq geq neq pm mathrm mathbf mathbb left right quad qquad ldots cdots overline hat vec bar dot tilde alpha beta gamma delta epsilon varepsilon zeta eta theta kappa lambda mu nu xi pi rho sigma tau phi varphi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Phi Psi Omega hline newline newpage clearpage maketitle tableofcontents'.split(' ');

function hasPackage(text:string,name:string){
  const body=text.indexOf('\\begin{document}'),head=body<0?text:text.slice(0,body);
  return new RegExp(`\\\\(?:usepackage|RequirePackage)(?:\\[[^\\]]*\\])?\\{[^}]*\\b${escapeRegExp(name)}\\b[^}]*\\}`).test(head);
}
/** Commands the report itself already defines, so they are not really undefined. */
const definedIn=(files:{content:string}[],command:string)=>files.some(file=>new RegExp(`\\\\(?:new|renew|provide)command\\*?\\s*\\{?\\\\${escapeRegExp(command)}\\b|\\\\def\\s*\\\\${escapeRegExp(command)}\\b`).test(file.content));

// Counts a swapped pair as one slip, because that is how people mistype.
function editDistance(a:string,b:string){
  const rows=[Array.from({length:b.length+1},(_,i)=>i)];
  for(let i=1;i<=a.length;i++){
    rows[i]=[i];
    for(let j=1;j<=b.length;j++){
      rows[i][j]=Math.min(rows[i-1][j]+1,rows[i][j-1]+1,rows[i-1][j-1]+(a[i-1]===b[j-1]?0:1));
      if(i>1&&j>1&&a[i-1]===b[j-2]&&a[i-2]===b[j-1])rows[i][j]=Math.min(rows[i][j],rows[i-2][j-2]+1);
    }
  }
  return rows[a.length][b.length];
}
// The one candidate that is clearly closest; two equally close ones need a person.
function closest(name:string,candidates:Iterable<string>,most:number):string|undefined {
  let best:string|undefined,distance=most+1,tie=false;
  for(const candidate of new Set(candidates)){
    if(candidate===name||Math.abs(candidate.length-name.length)>most)continue;
    const apart=editDistance(candidate,name);
    if(apart<distance){best=candidate;distance=apart;tie=false;}else if(apart===distance)tie=true;
  }
  return distance<=most&&!tie?best:undefined;
}
// smith2020 and smith2021 are two papers, not a typo.
const digits=(text:string)=>text.replace(/\D/g,'');
const nearKey=(name:string,keys:string[])=>closest(name,keys.filter(key=>digits(key)===digits(name)),name.length>=8?2:1)??unique(keys.filter(key=>key.toLowerCase()===name.toLowerCase()&&key!==name));
const unique=(list:string[])=>{const all=[...new Set(list)];return all.length===1?all[0]:undefined;};
const fileName=(path:string)=>path.split('/').pop()||path,stem=(path:string)=>path.replace(/\.[A-Za-z0-9]+$/,'');

/**
 * Compares the compiler log with the files and returns the repairs that can be
 * made with certainty, each with its reason. A failure that needs judgement gets
 * none: that is what the AI path is for.
 */
export function proposeQuickFixes(log:string,files:{path:string;content:string}[],inventory:string[]=[],problems:Problem[]=diagnose(log,files)):QuickFixResult {
  const base=new Map(files.map(file=>[cleanPath(file.path),file.content])),repaired=new Set<string>(),fixes:QuickFix[]=[];
  let changes:Change[]=[];
  const main=mainSource(files)||files.find(file=>/(^|\/)main\.tex$/i.test(file.path));
  const add=(problem:Problem,path:string,start:number,end:number,text:string,reason:string,why:string)=>{
    // Rules work on the original text, so one never touches what another changed.
    if(changes.some(change=>change.path===path&&change.start<end&&change.end>start)){return;}
    let shift=0;for(const change of changes)if(change.path===path&&change.end<=start)shift+=change.text.length-(change.end-change.start);
    const next=addChange(base,changes,{path,start:start+shift,end:end+shift,text,why,certain:true});
    if(next===changes)return;
    changes=next;repaired.add(problem.key);
    fixes.push({path,line:viewChange(base,{path,start,end,text,why}).line,reason});
  };
  const lineRange=(path:string,line:number)=>{const lines=(base.get(path)||'').split('\n'),start=lines.slice(0,line-1).reduce((sum,text)=>sum+text.length+1,0);return {start,text:lines[line-1]||''};};
  // Replaces one spot on a line, inside the part TeX reads.
  const swap=(problem:Problem,place:{path:string;line:number},pattern:RegExp,put:string,reason:string,why:string)=>{
    const {start,text}=lineRange(place.path,place.line),found=pattern.exec(withoutComment(text));
    if(found)add(problem,place.path,start+found.index,start+found.index+found[0].length,put,reason,why);
  };
  const added=new Set<string>();
  const addPackage=(problem:Problem,name:string,used:string)=>{
    if(!main)return false;
    if(added.has(name)){repaired.add(problem.key);return true;}
    const path=cleanPath(main.path),at=main.content.indexOf('\\begin{document}');
    if(at<0||hasPackage(main.content,name))return false;
    added.add(name);
    add(problem,path,at,at,`\\usepackage{${name}}\n`,`\\usepackage{${name}}（${used}）`,t('{{used}} is defined by the {{pkg}} package, which this report does not load.',{used,pkg:name}));
    return true;
  };

  for(const problem of problems){
    const [name='']=problem.names,[place]=problem.places,message=problem.messages.join(' ');

    if(problem.kind==='ends-early'&&main) {
      const path=cleanPath(main.path),ends=documentEnds(main),last=ends[ends.length-1];
      const after=main.content.split('\n').slice(last).some(line=>withoutComment(line).trim());
      const second=main.content.split('\n').slice(ends[0]).some(line=>/\\documentclass|\\begin\{document\}/.test(withoutComment(line)));
      // With one end and text after it, only the author knows which is wrong.
      if(ends.length<2||after||second)continue;
      for(const line of ends.slice(0,-1)) {
        const {start,text}=lineRange(path,line),alone=withoutComment(text).trim()==='\\end{document}',column=text.indexOf('\\end{document}');
        add(problem,path,alone?start:start+column,alone?start+text.length+1:start+column+14,'','\\end{document}',t('The report also ends on line {{line}}. TeX stops at the first \\end{document}, so everything between the two was missing from the PDF.',{line:last}));
      }
      continue;
    }

    if(problem.kind==='citation') {
      const near=nearKey(name,bibliographyKeys(files));
      if(near)for(const spot of problem.places) {
        const {text}=lineRange(spot.path,spot.line);if(!citing(name).test(text))continue;
        swap(problem,spot,new RegExp(`(?<=[{,]\\s*)${escapeRegExp(name)}(?=\\s*[,}])`),near,`${name} → ${near}`,t('The bibliography has no {{name}}, but it does have {{near}}.',{name,near}));
      }
      continue;
    }

    if(problem.kind==='reference') {
      const labels=files.flatMap(file=>[...file.content.matchAll(/\\label\{([^}]+)\}/g)].map(match=>match[1])),near=nearKey(name,labels);
      if(near)for(const spot of problem.places)swap(problem,spot,new RegExp(`(?<=\\{\\s*)${escapeRegExp(name)}(?=\\s*\\})`),near,`${name} → ${near}`,t('No \\label is called {{name}}, but there is one called {{near}}.',{name,near}));
      continue;
    }

    if(problem.missingFile) {
      const wanted=problem.missingFile,known=inventory.map(cleanPath);
      if(/\.bib$/i.test(wanted)) {
        const only=unique(known.filter(path=>/\.bib$/i.test(path)));
        if(only)for(const spot of problem.places)swap(problem,spot,new RegExp(`(?<=\\\\(?:bibliography|addbibresource)(?:\\[[^\\]]*\\])?\\{(?:[^}]*,)?\\s*)${escapeRegExp(stem(wanted))}(?:\\.bib)?(?=\\s*[,}])`),/addbibresource/.test(lineRange(spot.path,spot.line).text)?only:stem(only),`${wanted} → ${only}`,t('There is no {{name}} in this report. Its only bibliography file is {{near}}.',{name:wanted,near:only}));
        continue;
      }
      if(isImage(wanted)||/\.tex$/i.test(wanted)) {
        const same=(path:string)=>stem(fileName(path)).toLowerCase()===stem(fileName(wanted)).toLowerCase()&&(/\.tex$/i.test(wanted)?/\.tex$/i:/\.(png|jpe?g|pdf|eps)$/i).test(path);
        const found=unique(known.filter(same));
        if(found&&found!==wanted)for(const spot of problem.places)swap(problem,spot,new RegExp(`(?<=\\{\\s*)(?:\\.?/)?${escapeRegExp(stem(wanted))}(?:\\.[A-Za-z]+)?(?=\\s*\\})`),/\.tex$/i.test(wanted)?stem(found):found,`${wanted} → ${found}`,t('{{name}} does not exist, but {{near}} does.',{name:wanted,near:found}));
      }
      continue;
    }

    // \begin{a} ... \end{b}
    const mismatch=message.match(/\\begin\{([^}]+)\}\s+on input line\s+(\d+)\s+ended by\s+\\end\{([^}]+)\}/);
    if(mismatch){
      if(mismatch[1]!=='document'&&mismatch[3]!=='document')swap(problem,place||{path:main?cleanPath(main.path):'',line:Number(mismatch[2])},new RegExp(`\\\\end\\{${escapeRegExp(mismatch[3])}\\}`),`\\end{${mismatch[1]}}`,`\\end{${mismatch[3]}} → \\end{${mismatch[1]}}`,
        t('Line {{line}} opened {{opened}}, so it has to be closed with the same name.',{line:mismatch[2],opened:`\\begin{${mismatch[1]}}`}));
      continue;
    }

    const environment=message.match(/Environment\s+([A-Za-z@*]+)\s+undefined/);
    if(environment){const pkg=PACKAGE_FOR_NAME[environment[1]];if(pkg)addPackage(problem,pkg,environment[1]);continue;}

    if(problem.kind==='command'&&name&&!definedIn(files,name)){
      const pkg=PACKAGE_FOR_NAME[name];
      if(pkg&&addPackage(problem,pkg,`\\${name}`))continue;
      const used=files.filter(file=>/\.tex$/i.test(file.path)).flatMap(file=>[...file.content.matchAll(/\\([A-Za-z]{3,})/g)].map(match=>match[1])).filter(word=>word!==name);
      const near=KNOWN_TYPO[name]||closest(name,[...COMMON,...used],Math.min(2,Math.floor(name.length/3)));
      if(near)for(const spot of problem.places)swap(problem,spot,new RegExp(`\\\\${escapeRegExp(name)}(?![A-Za-z])`),`\\${near}`,`\\${name} → \\${near}`,t('{{name}} is not a command. The nearest one is {{near}}.',{name:`\\${name}`,near:`\\${near}`}));
    }
  }
  return {fixes,edits:toEdits(base,changes),changes,repaired};
}
