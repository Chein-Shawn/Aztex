// Rule-based LaTeX repairs that need no AI account, no download and no network.
// Covers the compile failures that are mechanically decidable; anything else is
// left to the user's own AI tool.
import {parseLatexLog} from '../../plugins/loggers/latex_visualizer/parser';

export interface QuickFixEdit {path:string;base:string;content:string;}
export interface QuickFix {path:string;line:number;reason:string;}
export interface QuickFixResult {fixes:QuickFix[];edits:QuickFixEdit[];}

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

function escapeForRegExp(value:string){return value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');}

function preambleInsertPoint(text:string){
  const body=text.indexOf('\\begin{document}');
  return body<0?-1:body;
}

function hasPackage(text:string,name:string){
  const head=text.slice(0,Math.max(preambleInsertPoint(text),0)||text.length);
  return new RegExp(`\\\\(?:usepackage|RequirePackage)(?:\\[[^\\]]*\\])?\\{[^}]*\\b${escapeForRegExp(name)}\\b[^}]*\\}`).test(head);
}

function addPackage(text:string,name:string){
  const at=preambleInsertPoint(text);
  if(at<0||hasPackage(text,name))return null;
  return `${text.slice(0,at)}\\usepackage{${name}}\n${text.slice(at)}`;
}

/** Commands the document itself already defines, so they are not really undefined. */
function definedLocally(text:string,command:string){
  return new RegExp(`\\\\(?:new|renew|provide)command\\*?\\s*\\{?\\\\${escapeForRegExp(command)}\\b`).test(text);
}

function nearestKnownCommand(text:string,command:string){
  if(KNOWN_TYPO[command])return KNOWN_TYPO[command];
  const used=new Set<string>();
  for(const match of text.matchAll(/\\([A-Za-z]{3,})/g))used.add(match[1]);
  used.delete(command);
  let best='',bestDistance=Number.POSITIVE_INFINITY;
  for(const candidate of used){
    if(Math.abs(candidate.length-command.length)>2)continue;
    const distance=editDistance(candidate,command);
    if(distance<bestDistance){bestDistance=distance;best=candidate;}
  }
  // Only a very close neighbour is a safe automatic correction.
  return bestDistance<=Math.min(2,Math.floor(command.length/3))?best:'';
}

function editDistance(a:string,b:string){
  let previous=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=1;i<=a.length;i++){
    const current=[i];
    for(let j=1;j<=b.length;j++)current[j]=Math.min(previous[j]+1,current[j-1]+1,previous[j-1]+(a[i-1]===b[j-1]?0:1));
    previous=current;
  }
  return previous[b.length];
}

function replaceOnLine(text:string,line:number,pattern:RegExp,replacement:string){
  const lines=text.split('\n');
  const index=line-1;
  if(index<0||index>=lines.length||!pattern.test(lines[index]))return null;
  lines[index]=lines[index].replace(pattern,replacement);
  return lines.join('\n');
}

/**
 * Reads the compiler log and returns the repairs that can be made with certainty.
 * Returns no edit when a failure needs judgement: that is what the AI path is for.
 */
export function proposeQuickFixes(log:string,files:{path:string;content:string}[]):QuickFixResult {
  const parsed=parseLatexLog(log||'').filter(entry=>entry.type==='error');
  const working=new Map(files.map(file=>[file.path.replace(/^\//,''),file.content]));
  const fixes:QuickFix[]=[];
  const pick=(name?:string)=>{
    const wanted=(name||'').replace(/^\//,'');
    if(wanted&&working.has(wanted))return wanted;
    const tail=[...working.keys()].find(path=>wanted&&path.endsWith(`/${wanted}`));
    return tail||[...working.keys()].find(path=>/(^|\/)main\.tex$/i.test(path))||[...working.keys()][0];
  };

  for(const entry of parsed){
    const path=pick(entry.file);
    if(!path)continue;
    const text=working.get(path)!;
    const line=entry.line||0;
    const message=`${entry.message} ${entry.fullMessage||''}`;

    // \begin{a} ... \end{b}
    const mismatch=message.match(/\\begin\{([^}]+)\}\s+on input line\s+(\d+)\s+ended by\s+\\end\{([^}]+)\}/);
    if(mismatch){
      const next=replaceOnLine(text,line||Number(mismatch[2]),new RegExp(`\\\\end\\{${escapeForRegExp(mismatch[3])}\\}`),`\\end{${mismatch[1]}}`);
      if(next){working.set(path,next);fixes.push({path,line,reason:`\\end{${mismatch[3]}} → \\end{${mismatch[1]}}`});continue;}
    }

    // Environment foo undefined
    const environment=message.match(/Environment\s+([A-Za-z@*]+)\s+undefined/);
    if(environment){
      const packageName=PACKAGE_FOR_NAME[environment[1]];
      if(packageName){
        const next=addPackage(text,packageName);
        if(next){working.set(path,next);fixes.push({path,line,reason:`\\usepackage{${packageName}}（${environment[1]} 環境）`});continue;}
      }
    }

    // Undefined control sequence
    if(/Undefined control sequence/i.test(entry.message)){
      const command=(entry.lineContent||'').match(/\\([A-Za-z@]+)\s*$/)?.[1]||message.match(/\\([A-Za-z@]+)\s*$/)?.[1];
      if(!command||definedLocally(text,command))continue;
      const packageName=PACKAGE_FOR_NAME[command];
      if(packageName){
        const next=addPackage(text,packageName);
        if(next){working.set(path,next);fixes.push({path,line,reason:`\\usepackage{${packageName}}（\\${command}）`});continue;}
      }
      const corrected=nearestKnownCommand(text,command);
      if(corrected&&line){
        const next=replaceOnLine(text,line,new RegExp(`\\\\${escapeForRegExp(command)}(?![A-Za-z])`),`\\\\${corrected}`);
        if(next){working.set(path,next);fixes.push({path,line,reason:`\\${command} → \\${corrected}`});continue;}
      }
    }

    // File xxx.sty not found, for a package the preamble asks for
    const missing=message.match(/File\s+[`']([^'`]+)\.sty'\s+not found/);
    if(missing&&line===0){
      // Needs a download decision; never silently drop a package the author chose.
      continue;
    }
  }

  const edits:QuickFixEdit[]=[];
  for(const file of files){
    const key=file.path.replace(/^\//,'');
    const next=working.get(key);
    if(next!==undefined&&next!==file.content)edits.push({path:key,base:file.content,content:next});
  }
  return {fixes,edits};
}
