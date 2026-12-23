// What the model needs to know besides the source itself.
//
// A failing compile is often not a mistake in the .tex at all: the engine is
// wrong for the packages in use, a figure was never uploaded, the bibliography
// style is missing, a font the document asks for is not in this distribution.
// None of that is visible in main.tex, so a model given only main.tex invents a
// source edit for a problem the source does not have.
//
// So every request carries a short inventory: which engine ran and what it
// tried, and every file in the report, including the ones whose bytes are not
// sent. An image is listed by name and size; that is enough to tell a missing
// \includegraphics target from a misspelled one.

import type {CompileOutcome} from '@/services/CompileResultService';

export interface ReportFile {path:string;size?:number;mimetype?:string;}

// Text that is worth sending in full: anything the compiler reads as source.
export const SOURCE_PATTERN=/\.(tex|ltx|latex|bib|bst|bbx|cbx|lbx|sty|cls|cfg|def|clo|tikz|pgf|txt|csv|md|typ)$/i;

const KIND:[RegExp,string][]=[
  [/\.(png|jpe?g|gif|webp|bmp|tiff?)$/i,'image'],
  [/\.(pdf|eps|ps)$/i,'figure or included document'],
  [/\.(svg|drawio)$/i,'drawing'],
  [/\.(ttf|otf|woff2?)$/i,'font file'],
  [/\.bib$/i,'bibliography'],
  [/\.(bst|bbx|cbx|lbx)$/i,'bibliography style'],
  [/\.(sty|cls)$/i,'local package or class'],
];

export function describeFileKind(path:string):string {
  for(const [pattern,kind] of KIND)if(pattern.test(path))return kind;
  if(/\.tex$/i.test(path))return 'LaTeX source';
  return 'file';
}

function size(bytes?:number):string {
  if(typeof bytes!=='number'||!Number.isFinite(bytes))return '';
  if(bytes<1024)return ` (${bytes} B)`;
  if(bytes<1024*1024)return ` (${Math.round(bytes/1024)} KB)`;
  return ` (${(bytes/1048576).toFixed(1)} MB)`;
}

const clean=(path:string)=>path.replace(/^\.?\//,'');

// Which engine ran, and what it tried first. A report that only compiles under
// xelatex but ran through pdflatex produces errors that look like source errors.
export function describeEngine(outcome?:CompileOutcome|null):string {
  if(!outcome)return '';
  const lines:string[]=[];
  if(outcome.engine)lines.push(`Compiler: ${outcome.engine}`);
  if(outcome.attempts?.length&&outcome.attempts.length>1)
    lines.push(`Engines tried, in order: ${outcome.attempts.map(a=>`${a.engine} (exit ${a.status})`).join(', ')}`);
  if(typeof outcome.status==='number')lines.push(`Exit status: ${outcome.status}`);
  if(outcome.status===0&&outcome.errors)lines.push(`TeX stepped over ${outcome.errors} errors and finished the PDF.`);
  else if(outcome.pdf?.length)lines.push(`A partial PDF of ${Math.round(outcome.pdf.length/1024)} KB was still produced.`);
  else if(outcome.status!==0)lines.push('No PDF was produced at all.');
  return lines.join('\n');
}

// Every file in the report, so a reference to one that is absent is visible as
// absent. Files whose text is sent in full are marked, so the model does not
// claim it cannot see a file it has.
export function describeFiles(all:ReportFile[],sent:string[]):string {
  if(!all.length)return '';
  const included=new Set(sent.map(clean));
  const rows=all.map(file=>{
    const path=clean(file.path);
    const mark=included.has(path)?'source below':describeFileKind(path);
    return `- ${path}${size(file.size)} — ${mark}`;
  });
  return `Every file in this report:\n${rows.join('\n')}`;
}

export function describeReportContext(outcome:CompileOutcome|null|undefined,all:ReportFile[],sent:string[]):string {
  const parts=[describeEngine(outcome),describeFiles(all,sent)].filter(Boolean);
  if(!parts.length)return '';
  return `About this report:\n${parts.join('\n\n')}`;
}
