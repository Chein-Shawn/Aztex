// A set of separate changes to the report, each with its own reason.
//
// Every change is kept as a range of the text the reader has now, so one can be
// left out without disturbing the others, and its line number is counted by Aztex
// rather than claimed by a model. A later repair is written against the text that
// already contains the earlier ones; where the two touch, they become one change.
export interface Change {path:string;/** Offsets in the original text. */start:number;end:number;text:string;why:string;/** Repaired by a rule, not by AI. */certain?:boolean;}
export type Texts=ReadonlyMap<string,string>;

export const linesBefore=(text:string,offset:number)=>text.slice(0,offset).split('\n').length;
const ofFile=(changes:Change[],path:string)=>changes.filter(change=>change.path===path);

export function applyChanges(base:string,changes:Change[]):string {
  let out='',at=0;
  for(const change of changes){out+=base.slice(at,change.start)+change.text;at=change.end;}
  return out+base.slice(at);
}
export const changedText=(base:Texts,changes:Change[],path:string)=>applyChanges(base.get(path)||'',ofFile(changes,path));

/** Adds one replacement, given in offsets of the text that contains `changes`. */
export function addChange(base:Texts,changes:Change[],next:Change):Change[] {
  const original=base.get(next.path)||'',own=ofFile(changes,next.path),others=changes.filter(change=>change.path!==next.path);
  const current=applyChanges(original,own);
  // Narrow it to the lines that differ, so quoted context is not part of it.
  const {start,end,text}=narrow(current,next);
  if(current.slice(start,end)===text)return changes;
  const before:Change[]=[],touched:{change:Change;from:number;to:number}[]=[],after:Change[]=[];
  let shift=0;
  for(const change of own) {
    const from=change.start+shift,to=from+change.text.length,removed=change.end-change.start;
    if(from<end&&to>start)touched.push({change,from,to});
    else if(to<=start)before.push(change);
    else after.push(change);
    shift+=change.text.length-removed;
  }
  const moved=before.reduce((sum,change)=>sum+change.text.length-(change.end-change.start),0);
  const from=Math.min(start,...touched.map(item=>item.from)),to=Math.max(end,...touched.map(item=>item.to));
  const grown=touched.reduce((sum,{change})=>sum+change.text.length-(change.end-change.start),0);
  const merged:Change={...next,start:from-moved,end:to-moved-grown,text:current.slice(from,start)+text+current.slice(end,to),
    why:[...new Set([...touched.map(item=>item.change.why),next.why])].filter(Boolean).join(' '),certain:next.certain&&touched.every(item=>item.change.certain)};
  const list=original.slice(merged.start,merged.end)===merged.text?[...before,...after]:[...before,merged,...after];
  return [...others,...list];
}
function narrow(current:string,{start,end,text}:Change):{start:number;end:number;text:string} {
  const old=current.slice(start,end),a=old.split('\n'),b=text.split('\n'),most=Math.min(a.length,b.length);
  let head=0,tail=0;
  while(head<most&&a[head]===b[head])head++;
  while(tail<most-head&&a[a.length-1-tail]===b[b.length-1-tail])tail++;
  const from=start+a.slice(0,head).reduce((sum,line)=>sum+line.length+1,0),gone=a.slice(head,a.length-tail).join('\n'),put=b.slice(head,b.length-tail).join('\n');
  if(a.length===head+tail&&b.length===head+tail)return {start,end:start,text:''};
  if(a.length===head+tail)return tail?{start:from,end:from,text:`${put}\n`}:{start:end,end,text:`\n${put}`};
  if(b.length===head+tail)return tail?{start:from,end:from+gone.length+1,text:''}:{start:from-1,end,text:''};
  return {start:from,end:from+gone.length,text:put};
}
/** The lines a change touches, before and after, for showing it on its own. */
export function viewChange(base:Texts,change:Change):{line:number;endLine:number;before:string;after:string;inserted:boolean} {
  const text=base.get(change.path)||'',{start,end}=change,lineEnds=(at:number)=>at>=text.length||text[at]==='\n';
  const opens=start===0||text[start-1]==='\n';
  // Whole new lines, before a line or after one.
  if(start===end&&opens&&change.text.endsWith('\n')){const line=linesBefore(text,start);return {line,endLine:line,before:'',after:change.text.slice(0,-1),inserted:true};}
  if(start===end&&lineEnds(start)&&change.text.startsWith('\n')){const line=linesBefore(text,start)+1;return {line,endLine:line,before:'',after:change.text.slice(1),inserted:true};}
  // Whole lines taken out, with the line break before or after them.
  if(!change.text&&end>start&&opens&&text[end-1]==='\n')return {line:linesBefore(text,start),endLine:linesBefore(text,end-1),before:text.slice(start,end-1),after:'',inserted:false};
  if(!change.text&&end>start&&text[start]==='\n'&&lineEnds(end))return {line:linesBefore(text,start+1),endLine:linesBefore(text,end),before:text.slice(start+1,end),after:'',inserted:false};
  const from=start?text.lastIndexOf('\n',start-1)+1:0,next=text.indexOf('\n',end),to=next<0?text.length:next;
  return {line:linesBefore(text,from),endLine:linesBefore(text,to),before:text.slice(from,to),after:text.slice(from,start)+change.text+text.slice(end,to),inserted:false};
}
export function toEdits(base:Texts,changes:Change[]):{path:string;base:string;content:string}[] {
  return [...new Set(changes.map(change=>change.path))].map(path=>({path,base:base.get(path)||'',content:changedText(base,changes,path)})).filter(edit=>edit.base!==edit.content);
}
/** Lines of real content that disappear; a repair should not need many. */
export function linesLost(base:Texts,change:Change):number {
  const count=(text:string)=>text.split('\n').filter(line=>line.trim()&&!/^\s*%/.test(line)).length;
  const {before,after}=viewChange(base,change);return Math.max(0,count(before)-count(after));
}
/**
 * Moves changes to a text that was edited meanwhile. A change follows when its
 * lines, with the ones next to them, still exist exactly once; `lost` holds the rest.
 */
export function followText(base:string,current:string,changes:Change[]):{changes:Change[];lost:Change[]} {
  if(base===current)return {changes,lost:[]};
  const kept:Change[]=[],lost:Change[]=[];
  for(const change of changes) {
    const line=(at:number)=>at<=0?0:base.lastIndexOf('\n',at-1)+1,stop=(at:number)=>{const next=base.indexOf('\n',at);return next<0?base.length:next;};
    const from=line(line(change.start)-1),to=stop(Math.min(base.length,stop(change.end)+1)),around=base.slice(from,to);
    const at=current.indexOf(around);
    if(!around.trim()||at<0||current.indexOf(around,at+1)>=0){lost.push(change);continue;}
    kept.push({...change,start:at+change.start-from,end:at+change.end-from});
  }
  return {changes:kept.sort((a,b)=>a.start-b.start),lost};
}
