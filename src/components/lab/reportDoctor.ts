// Turns a compiler log into the list of problems a report has, each with the
// place in the source where it can be repaired.
//
// TeX says "Citation `x' undefined on input line 312" and stops there. Whether
// the key is misspelled, the .bib file has another name, or the entry was never
// written is visible only by comparing the log with the files. This does that
// comparison once, for the list of errors, the local repairs and the AI request.
import {parseLatexLog,type DiagnosticKind,type ParsedError} from '../../plugins/loggers/latex_visualizer/parser';

export interface DoctorFile {path:string;content:string;}
export interface Place {path:string;line:number;endLine?:number;}
export interface Problem {
  /** Same text for the same problem in two compiles, so results can be compared. */
  key:string;
  kind:DiagnosticKind|'ends-early'|'other';
  severity:'error'|'warning';
  /** Changes only the look; the content is all there. */
  cosmetic:boolean;
  names:string[];
  entry:ParsedError;
  /** What the compiler said, without repeats. */
  messages:string[];
  places:Place[];
  count:number;
  /** A file the report asks for and does not have. */
  missingFile?:string;
}
const IMAGE=/\.(png|jpe?g|pdf|eps|svg)$/i,TEX=/\.(tex|ltx|latex|sty|cls)$/i,MOST_PLACES=60;
export const cleanPath=(path:string)=>path.trim().replace(/^\.?\/+/,'');
export const escapeRegExp=(value:string)=>value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
/** The part of a line TeX reads: everything before a % that is not escaped. */
export const withoutComment=(line:string)=>line.replace(/(^|[^\\])((?:\\\\)*)%.*$/,'$1$2');

function find(files:DoctorFile[],pattern:RegExp,only=TEX):Place[] {
  const places:Place[]=[];
  for(const file of files)if(only.test(file.path)) {
    const lines=file.content.split('\n');
    for(let index=0;index<lines.length;index++)if(pattern.test(withoutComment(lines[index]))) {
      places.push({path:cleanPath(file.path),line:index+1});
      if(places.length>=MOST_PLACES)return places;
    }
  }
  return places;
}
const keyed=(commands:string,name:string)=>new RegExp(`\\\\(?:${commands})\\*?(?:\\s*\\[[^\\]]*\\])*\\s*\\{(?:[^}]*,)?\\s*${escapeRegExp(name)}\\s*(?:,[^}]*)?\\}`);
export const CITE='[A-Za-z]*cite[A-Za-z]*',REF='(?:eq|auto|page|name|[cCvV])?ref(?:range)?',BIB_FILES='bibliography|addbibresource|addglobalbib';
export const citing=(name:string)=>keyed(CITE,name);
export const mainSource=(files:DoctorFile[])=>files.find(file=>TEX.test(file.path)&&/^[^%\n]*\\documentclass/m.test(file.content));
export function bibliographyKeys(files:DoctorFile[]):string[] {
  return files.flatMap(file=>/\.bib$/i.test(file.path)?[...file.content.matchAll(/^\s*@(?!comment|string|preamble)\w+\s*[{(]\s*([^\s,]+)\s*,/gim)].map(match=>match[1])
    :TEX.test(file.path)?[...file.content.matchAll(/\\bibitem(?:\[[^\]]*\])?\{([^}]+)\}/g)].map(match=>match[1].trim()):[]);
}
const squeeze=(text:string)=>text.replace(/\s+/g,'');

// The line the log gives is right for the file being read, but the file itself
// is guessed from parentheses. The quoted source says whether the guess holds.
function fromLog(entry:ParsedError,files:DoctorFile[]):Place[] {
  if(!entry.line)return [];
  if(!files.length)return entry.file?[{path:cleanPath(entry.file),line:entry.line}]:[];
  const wanted=cleanPath(entry.file||''),named=files.filter(file=>cleanPath(file.path)===wanted||cleanPath(file.path).endsWith(`/${wanted}`));
  const at=(file:DoctorFile):Place=>({path:cleanPath(file.path),line:entry.line!,...(entry.endLine?{endLine:entry.endLine}:{})});
  const holds=(file:DoctorFile)=>entry.line!<=file.content.split('\n').length;
  const quote=squeeze((entry.lineContent||'').replace(/^\.\.\./,''));
  const agrees=(file:DoctorFile)=>quote.length>2&&squeeze(file.content.split('\n')[entry.line!-1]||'').includes(quote);
  const sources=files.filter(file=>/\.(tex|ltx|latex|sty|cls|bib|bbl)$/i.test(file.path));
  const exact=named.find(agrees)||sources.find(agrees)||named.find(holds);
  return exact?[at(exact)]:[];
}
// Text TeX swallowed after an unclosed brace: "{bold text. \par Next paragraph."
function swallowed(text:string,files:DoctorFile[]):Place[] {
  const start=squeeze(text.split('\\par')[0]).slice(0,40);
  if(start.length<4)return [];
  for(const file of files)if(TEX.test(file.path)) {
    const lines=file.content.split('\n'),index=lines.findIndex(line=>squeeze(line).includes(start));
    if(index>=0)return [{path:cleanPath(file.path),line:index+1}];
  }
  return [];
}
const stem=(name:string)=>name.replace(/\.[A-Za-z0-9]+$/,'');
function asking(name:string,files:DoctorFile[]):Place[] {
  const base=cleanPath(name),forms=[...new Set([base,stem(base)])].map(escapeRegExp).join('|');
  const exact=new RegExp(`\\\\[A-Za-z]+\\*?(?:\\s*\\[[^\\]]*\\])*\\s*\\{(?:[^}]*,)?\\s*(?:\\.?/)?(?:${forms})\\s*(?:,[^}]*)?\\}`);
  const places=find(files,exact);if(places.length)return places;
  // \graphicspath and \input@path leave only the last part of the path in the log.
  const last=escapeRegExp(stem(base).split('/').pop()||base);
  return find(files,new RegExp(`\\\\[A-Za-z]+\\*?(?:\\s*\\[[^\\]]*\\])*\\s*\\{[^}]*${last}[^}]*\\}`));
}
export function locate(entry:ParsedError,files:DoctorFile[]):Place[] {
  const [name='']=entry.names||[];
  const logged=fromLog(entry,files),or=(places:Place[])=>places.length?places:logged;
  switch(entry.kind) {
    case 'citation':return or(find(files,citing(name)));
    case 'reference':return or(find(files,keyed(REF,name)));
    case 'label':return or(find(files,keyed('label',name)));
    case 'file':return /\.(bib|bst)$/i.test(name)?or(find(files,new RegExp(`\\\\(?:${/\.bst$/i.test(name)?'bibliographystyle':BIB_FILES})\\b(?!style)`))):or(asking(name,files));
    case 'character':return find(files,new RegExp(escapeRegExp(name)),/\.(tex|ltx|latex|bib|bbl)$/i);
    case 'bib-entry':return or(find(files,new RegExp(`@\\w+\\s*[{(]\\s*${escapeRegExp(name)}\\s*,`),/\.bib$/i));
    case 'runaway':return name?or(swallowed(name,files)):logged;
    case 'stopped':{const main=mainSource(files);return logged.length||!main?logged:[{path:cleanPath(main.path),line:main.content.trimEnd().split('\n').length}];}
    default:
      if(/thebibliography/.test(entry.message))return or(find(files,new RegExp(`\\\\(?:${BIB_FILES})\\b`)));
      return logged;
  }
}

/** Lines of \end{document} in the main file. TeX ignores all that follows the first. */
export function documentEnds(main?:DoctorFile):number[] {
  return main?main.content.split('\n').flatMap((line,index)=>/\\end\{document\}/.test(withoutComment(line))?[index+1]:[]):[];
}
function endsEarly(files:DoctorFile[]):Problem|undefined {
  const main=mainSource(files),[first]=documentEnds(main);
  if(!main||!first)return;
  const rest=main.content.split('\n').slice(first).filter(line=>withoutComment(line).trim());
  if(!rest.length)return;
  const path=cleanPath(main.path),ends=documentEnds(main),message=`Text after \\end{document}: ${rest.length} lines are never typeset`;
  return {messages:[message],key:'ends-early',kind:'ends-early',severity:'error',cosmetic:false,names:[String(rest.length)],count:1,places:(ends.length>1?ends:[first]).map(line=>({path,line})),
    entry:{type:'error',message,file:path,line:first}};
}

const identity=(entry:ParsedError)=>{
  if(entry.kind==='character')return 'character';
  // Numbers in a message are places, which move when a line is added above.
  const said=['bib-entry','citation','reference','label','file','command'].includes(entry.kind||'')&&entry.names?.length?'':entry.message.replace(/\d+/g,'#');
  return [entry.kind||'other',entry.kind==='box'?'':(entry.names||[]).join(','),said].join('|');
};

/** Every problem of a compile, the ones that change the content first. */
export function diagnose(log:string,files:DoctorFile[]=[]):Problem[] {
  const problems=new Map<string,Problem>(),early=endsEarly(files);
  if(early)problems.set(early.key,early);
  for(const entry of parseLatexLog(log||'')) {
    if(entry.kind==='rerun')continue;
    const key=identity(entry),places=locate(entry,files),known=problems.get(key);
    if(known) {
      known.count++;
      const text=entry.fullMessage||entry.message;if(!known.messages.includes(text)&&known.messages.length<6)known.messages.push(text);
      const [also]=entry.names||[];
      if(entry.kind==='character'&&also&&!known.names.includes(also))known.names.push(also);
      // Of several lines that are too wide, the widest says how bad it is.
      if(entry.kind==='box'&&Number(also)>Number(known.names[0]||0))known.names=[also];
      for(const place of places)if(known.places.length<MOST_PLACES&&!known.places.some(other=>other.path===place.path&&other.line===place.line))known.places.push(place);
      if(entry.type==='error')known.severity='error';
      continue;
    }
    const [name]=entry.names||[],cosmetic=entry.kind==='box'||entry.kind==='font';
    problems.set(key,{key,kind:entry.kind||'other',cosmetic,entry,messages:[entry.fullMessage||entry.message],places,count:1,
      names:entry.kind==='character'?[name]:[...(entry.names||[])],
      // Printed as [?] or ??, or left out of the page: wrong content, not a hint.
      severity:entry.type==='error'||['citation','reference','character'].includes(entry.kind||'')?'error':'warning',
      ...(entry.kind==='file'&&name?{missingFile:cleanPath(name)}:{})});
  }
  for(const problem of problems.values()) {
    if(['citation','reference','file'].includes(problem.kind)&&problem.places.length)problem.count=problem.places.length;
    // An unclosed $ is reported again at the empty line that ends the paragraph.
    if(problem.places.length>1) {
      const text=(place:Place)=>files.find(file=>cleanPath(file.path)===place.path)?.content.split('\n')[place.line-1]?.trim();
      const written=problem.places.filter(text);if(written.length)problem.places=written;
    }
  }
  const order=(problem:Problem)=>problem.kind==='ends-early'?0:problem.severity==='error'?1:problem.cosmetic?3:2;
  return [...problems.values()].sort((a,b)=>order(a)-order(b));
}
export interface Tally {errors:number;warnings:number;}
export const tally=(problems:Problem[]):Tally=>({errors:problems.filter(problem=>problem.severity==='error').length,warnings:problems.filter(problem=>problem.severity==='warning').length});
export const isImage=(name:string)=>IMAGE.test(name)||!/\.[A-Za-z0-9]+$/.test(name);

// ---- What the AI is told ----

const list=(items:string[],most=40)=>items.slice(0,most).join(', ')+(items.length>most?`, and ${items.length-most} more`:'');
/** Each problem with its number, place and the source there, most important first. */
export function describeProblems(problems:Problem[],files:DoctorFile[],limit=24000):string {
  const contents=new Map(files.map(file=>[cleanPath(file.path),file.content.split('\n')])),out:string[]=[];
  let size=0;
  problems.forEach((problem,index)=>{
    const where=problem.places.slice(0,6).map(place=>`${place.path}:${place.line}`).join(', ');
    const rows=[`P${index+1} [${problem.cosmetic?'appearance only':problem.severity}] ${problem.kind==='character'?`The font has no glyph for: ${list(problem.names)}`:problem.messages.join('; ')}`,
      where?`  at ${where}${problem.places.length>6?` and ${problem.places.length-6} more places`:''}`:'  no single place in the source'];
    if(problem.entry.lineContent)rows.push(`  TeX stopped reading at: ${problem.entry.lineContent.trim().slice(0,200)}`);
    for(const place of problem.places.slice(0,problem.cosmetic?1:3)) {
      const lines=contents.get(place.path);if(!lines)continue;
      const around=problem.cosmetic?0:1;
      for(let line=Math.max(1,place.line-around);line<=Math.min(lines.length,place.line+around);line++)if(lines[line-1].trim())rows.push(`  | ${lines[line-1].slice(0,240)}`);
    }
    const text=rows.join('\n');
    if(size+text.length>limit)return;
    size+=text.length;out.push(text);
  });
  return `Problems found by the compiler, most important first:\n${out.join('\n')}${out.length<problems.length?`\n(${problems.length-out.length} more, all less important)`:''}`;
}
export function describeFindings(problems:Problem[],files:DoctorFile[]):string {
  const main=mainSource(files),ends=documentEnds(main),keys=bibliographyKeys(files),rows:string[]=[];
  const cited=problems.filter(problem=>problem.kind==='citation').flatMap(problem=>problem.names);
  if(main)rows.push(`Main file: ${cleanPath(main.path)}`);
  if(!main)rows.push('No file with \\documentclass was found.');
  else if(!ends.length)rows.push('\\end{document} is missing.');
  else if(problems.some(problem=>problem.kind==='ends-early'))rows.push(`TeX stopped at the first of ${ends.length} \\end{document}; the text after it is not in the PDF.`);
  else rows.push('The document has one \\end{document} and nothing after it.');
  if(cited.length)rows.push(`Cited but not in the bibliography: ${list(cited)}`,`Keys the bibliography does have: ${keys.length?list(keys,120):'none'}`);
  const missing=problems.flatMap(problem=>problem.missingFile?[problem.missingFile]:[]);
  if(missing.length)rows.push(`Files the report asks for that do not exist: ${list(missing)}`);
  return `What Aztex checked:\n${rows.map(row=>`- ${row}`).join('\n')}`;
}
/** The log without the lines that only say what TeX loaded. */
export function essentialLog(log:string,limit=4000):string {
  const noise=/^(?:Missing character|\(?\/texlive|\s*\(?\/|File: |Package: |Document Class: |Package \S+ Info|LaTeX Info|LaTeX Font Info|\\[A-Za-z@_:]+=|\(\w+\)\s|TEXMFLOG|MISSFONTLOG|program exited|\s*$)/;
  const text=log.split('Here is how much of TeX')[0].replace(/^[^]*\n\$ (?=(?:pdf|xe|lua)latex)/,'');
  const lines=text.split('\n').filter(line=>!noise.test(line)&&!/^[\s)]*$/.test(line)),first=lines.findIndex(line=>/^! |Warning:|^Runaway|^(?:Over|Under)full/.test(line));
  return lines.slice(Math.max(0,first)).join('\n').slice(-limit);
}
