// Chooses what an AI service gets to read.
//
// Sending a whole report is slow, runs into the limits of free services, and
// hides the few lines that matter. A report that fits is sent as it is. A longer
// one is reduced to the preamble, the lines around each error or the selection,
// and the definitions of the commands used there.
import {parseLatexLog} from '../../plugins/loggers/latex_visualizer/parser';
import type {SourceFile} from './aiEditContract';
import {rankSources} from './chromeAI';

export interface PackedFile extends SourceFile {/** Inclusive, 1-based line ranges that are shown. */ranges:[number,number][];}
export interface Pack {files:PackedFile[];partial:boolean;}
const AROUND=40;
const clean=(path:string)=>path.replace(/^\.?\//,'');

function merge(ranges:[number,number][]):[number,number][] {
  const result:[number,number][]=[];
  for(const [from,to] of [...ranges].sort((a,b)=>a[0]-b[0])) {
    const last=result[result.length-1];
    if(last&&from<=last[1]+1)last[1]=Math.max(last[1],to);else result.push([from,to]);
  }
  return result;
}

export function packSources(files:SourceFile[],log:string,limit:number,focus?:{path:string;line:number;endLine:number},places?:{path:string;line:number;endLine?:number}[]):Pack {
  const lines=files.map(file=>file.content.split('\n')),all=(index:number):[number,number]=>[1,lines[index].length];
  if(files.reduce((sum,file)=>sum+file.content.length,0)<=limit)
    return {partial:false,files:rankSources(files,log).map(file=>({...file,ranges:[all(files.indexOf(file))]}))};

  const chosen=files.map(()=>[] as [number,number][]);
  let left=limit;
  // Adds lines only while they fit, so the most useful ones are added first.
  const add=(index:number,from:number,to:number)=>{
    const have=chosen[index],shown=(line:number)=>have.some(range=>line>=range[0]&&line<=range[1]);
    let start=0;
    const flush=(end:number)=>{if(start)have.push([start,end]);start=0;};
    for(let line=Math.max(1,from);line<=Math.min(to,lines[index].length);line++) {
      if(shown(line)){flush(line-1);continue;}
      const cost=lines[index][line-1].length+1;
      if(cost>left){flush(line-1);return;}
      left-=cost;start=start||line;
    }
    flush(Math.min(to,lines[index].length));
  };
  const find=(path?:string)=>{
    const wanted=clean(path||'');
    const exact=files.findIndex(file=>clean(file.path)===wanted);
    return exact>=0?exact:files.findIndex(file=>wanted&&clean(file.path).endsWith(`/${wanted}`));
  };
  const main=Math.max(0,files.findIndex(file=>/\\documentclass/.test(file.content)));

  const spots:[number,number,number][]=[];
  if(focus){const index=find(focus.path);if(index>=0)spots.push([index,focus.line,focus.endLine]);}
  // Places Aztex already worked out, warnings included, most important first.
  else if(places?.length)for(const place of places.slice(0,24)){const index=find(place.path);if(index>=0)spots.push([index,place.line,place.endLine||place.line]);}
  else for(const error of parseLatexLog(log||'').filter(entry=>entry.type==='error').slice(0,8))
    if(error.line)spots.push([error.file&&find(error.file)>=0?find(error.file):main,error.line,error.line]);

  // The exact lines first, then what surrounds them, then the preamble.
  for(const [index,from,to] of spots)add(index,from-3,to+3);
  const begin=lines[main].findIndex(line=>line.includes('\\begin{document}'));
  if(begin>=0)add(main,Math.max(1,begin-60),begin+1);
  for(const [index,from,to] of spots)add(index,from-AROUND,to+AROUND);
  if(begin>=0)add(main,1,begin+1);

  const used=new Set(spots.flatMap(([index,from,to])=>[...lines[index].slice(Math.max(0,from-4),to+3).join('\n').matchAll(/\\([A-Za-z@]+)/g)].map(match=>match[1])));
  lines.forEach((content,index)=>content.forEach((line,at)=>{
    const defined=line.match(/\\(?:(?:re)?newcommand|providecommand|def|newenvironment|DeclareMathOperator)\*?\s*\{?\\?([A-Za-z@]+)/)?.[1];
    if(defined&&used.has(defined))add(index,at+1,at+3);
  }));
  // Spend what is left in reading order: for a request without an error, the
  // start of the main file is the best guess.
  for(const file of rankSources(files,log)){const index=files.indexOf(file);add(index,1,lines[index].length);}
  return {partial:true,files:rankSources(files,log).map(file=>({...file,ranges:merge(chosen[files.indexOf(file)])})).filter(file=>file.ranges.length)};
}

export function describePack(pack:Pack,numbered=false):string {
  return pack.files.map(file=>{
    const lines=file.content.split('\n'),out:string[]=[`${numbered?'FILE':'<<<FILE'} ${clean(file.path)}`];
    let previous=0;
    for(const [from,to] of file.ranges) {
      if(from>previous+1)out.push(`[lines ${previous+1}-${from-1} not shown]`);
      for(let line=from;line<=to;line++)out.push(numbered?`${line}: ${lines[line-1]}`:lines[line-1]);
      previous=to;
    }
    if(previous<lines.length)out.push(`[lines ${previous+1}-${lines.length} not shown]`);
    return out.join('\n');
  }).join('\n\n');
}
export const PARTIAL_NOTE='Only part of the report is shown. Lines marked "not shown" exist and are fine. Never copy such a marker, and never report hidden text as missing.';
