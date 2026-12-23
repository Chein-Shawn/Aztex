// A strict, escape-free edit format shared by every AI source (Chrome's built-in
// model, the browser extension, anything added later).
//
// JSON is the obvious choice and the wrong one here: LaTeX is mostly backslashes,
// and smaller models escape them inconsistently, so a single \n inside a string
// silently corrupts a report. This format never requires escaping, because every
// marker is a whole line that LaTeX source does not produce.
//
//   <<<FILE main.tex
//   <<<WHY
//   The table uses \toprule, which only the booktabs package defines.
//   <<<FIND
//   \begin{document}
//   <<<REPLACE
//   \usepackage{booktabs}
//   \begin{document}
//   <<<END
//
// Anything before the first marker is the explanation. Each FIND must appear
// exactly once in that file: a model that invents context fails loudly instead of
// overwriting the wrong place.
//
// Not every cause of a failed compile lives in the source. A missing font, the
// wrong engine, a figure that was never uploaded: no edit fixes those, and a
// model forced to answer only in edits will invent one that does nothing. So the
// reply has a second, optional part addressed to the reader:
//
//   <<<NOTES
//   The document asks for Noto Serif CJK TC, which this TeX distribution does
//   not carry. Either install it or switch to a font that ships with TeX Live.
//   <<<END
//
// The notes are prose, shown as written. "<<<NOTES P3" ties one to a numbered
// problem, so Aztex can offer the matching action, such as uploading the figure.
//
// Models count lines badly, and a wrong number in a reason is worse than none. So
// a reason quotes the other line instead, as @@that line@@, and Aztex looks it up.
import {addChange,changedText,toEdits,type Change} from './sourceChanges';

export interface SourceFile {path:string;content:string;}
export interface ContractEdit {path:string;base:string;content:string;}
export interface ContractNote {text:string;/** Numbers of the problems it is about, counted from 1. */problems:number[];}
export interface ContractResult {explanation:string;notes:string;edits:ContractEdit[];rejected:string[];changes:Change[];noteList?:ContractNote[];}

const normalisePath=(path:string)=>path.trim().replace(/^\.?\//,'');

export const EDIT_CONTRACT=[
  'You repair LaTeX reports. Your reply has two parts, in this order, and nothing else.',
  '',
  'Part 1, edits that are applied automatically. One block per change:',
  '',
  '<<<FILE relative/path.tex',
  '<<<WHY',
  'one or two sentences for the author: what is wrong here, and why this change is right',
  '<<<FIND',
  'the exact lines to replace, copied character for character from the file',
  '<<<REPLACE',
  'the lines that replace them',
  '<<<END',
  '',
  'Part 2, optional, for anything an edit cannot fix. Plain prose for the author:',
  '',
  '<<<NOTES',
  'A missing font, the wrong engine, a figure that was never uploaded, a package',
  'this distribution does not carry: say what is wrong and what the author should',
  'do about it. Use one block per subject. When problems are numbered, write the',
  'numbers in the marker, such as <<<NOTES P3 or <<<NOTES P3 P4.',
  '<<<END',
  '',
  'Rules:',
  '- One short sentence of explanation first, before any marker. No other prose outside the blocks.',
  '- No markdown, no code fences, no comments about what you did.',
  '- The FIND lines must appear exactly once in that file. Copy them, never retype them.',
  '- Keep FIND as short as possible while still unique: a few lines, never a whole file.',
  '- Make one block per mistake, so the author can accept each on its own. Every block needs its WHY.',
  '- Never write a line number in WHY or NOTES. To point at another line, copy it between @@ marks, for example: the report already ends at @@\\end{document}@@ above. Aztex shows the number.',
  '- Change only what is needed to fix the error. Never alter data, numbers or conclusions.',
  '- To add a package, FIND the \\begin{document} line and REPLACE it with the \\usepackage line followed by it.',
  '- Only edit a file whose contents are given above. Never invent a file.',
  '- Put in NOTES anything you cannot fix with an edit, and say plainly that it needs the author.',
  '- If an edit is a workaround rather than the real fix, make the edit and explain the real fix in NOTES.',
  '- If you can fix nothing, reply with the explanation and a NOTES block, and no <<<FILE block.',
].join('\n');

export function describeSources(files:SourceFile[]):string {
  return files.map(file=>`<<<FILE ${normalisePath(file.path)}\n${file.content}`).join('\n\n');
}

// Strip the code fences a model wraps around the answer even when told not to.
function unfence(reply:string):string {
  const fenced=reply.match(/^\s*```[^\n]*\n([\s\S]*?)\n```\s*$/);
  return (fenced?fenced[1]:reply).replace(/\r\n/g,'\n');
}

export function parseContractReply(reply:string,files:SourceFile[]):ContractResult {
  const base=new Map(files.map(file=>[normalisePath(file.path),file.content]));
  const lines=unfence(reply).split('\n');
  const explanation:string[]=[],rejected:string[]=[],noteList:ContractNote[]=[];
  let changes:Change[]=[],index=0;
  while(index<lines.length&&!/^<<<(FILE|NOTES)\b/.test(lines[index]))explanation.push(lines[index++]);
  while(index<lines.length) {
    const header=lines[index++];
    const collect=()=>{const body:string[]=[];while(index<lines.length&&!lines[index].startsWith('<<<'))body.push(lines[index++]);return body.join('\n');};
    const skip=(marker:string)=>{if(index<lines.length&&lines[index].startsWith(marker)){index++;return true;}return false;};
    if(header.startsWith('<<<NOTES')) {
      // Prose for the reader, kept as written. A model that forgets the closing
      // marker should not cost the reader the notes, so a later block ends it too.
      const text=collect().trim();skip('<<<END');
      if(text)noteList.push({text,problems:[...header.matchAll(/\bP(\d+)\b/g)].map(match=>Number(match[1]))});
      continue;
    }
    if(!header.startsWith('<<<FILE'))continue;
    const path=normalisePath(header.slice('<<<FILE'.length));
    let why='',more=true;
    // Some models close the reason with its own END, or put it after the edit.
    if(skip('<<<WHY')){why=collect().trim();skip('<<<END');}
    while(more) {
      skip('<<<FIND');
      const find=collect();skip('<<<REPLACE');
      const replace=collect();skip('<<<END');
      if(skip('<<<WHY')){why=why||collect().trim();skip('<<<END');}
      // A second pair under the same header belongs to the same file.
      more=index<lines.length&&lines[index].startsWith('<<<FIND');
      if(!base.has(path)){rejected.push(`${path}: not part of this report`);continue;}
      if(!find.trim()){rejected.push(`${path}: empty search text`);continue;}
      const current=changedText(base,changes,path),occurrences=current.split(find).length-1;
      if(occurrences!==1){rejected.push(`${path}: search text ${occurrences?'matches more than once':'does not match'}`);continue;}
      const start=current.indexOf(find);
      changes=addChange(base,changes,{path,start,end:start+find.length,text:replace,why});
    }
  }
  return {explanation:explanation.join('\n').trim(),notes:noteList.map(note=>note.text).join('\n\n'),edits:toEdits(base,changes),rejected,changes,noteList};
}
