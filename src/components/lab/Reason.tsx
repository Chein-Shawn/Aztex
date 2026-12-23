// Shows why a change is right, with links to the lines it talks about.
import {Fragment} from 'react';
import {useTranslation} from 'react-i18next';
import {goToSource} from './goToSource';
import {linesBefore,type Change,type Texts} from './sourceChanges';

export type ReasonPart=string|{path:string;line:number}|{code:string};
/** A quoted line becomes a place; a number a model made up is left out. */
export function reasonParts(text:string,base:Texts,change?:Change):ReasonPart[] {
  const own=change?.certain?text:text.replace(/第\s*\d+\s*(?:[-–~至到]\s*\d+\s*)?行/g,'附近').replace(/\b(?:on |at )?lines? \d+(?:\s*[-–]\s*\d+)?\b/gi,'nearby');
  return own.split(/(@@[^\n]+?@@)/).filter(Boolean).map(part=>{
    const quoted=part.match(/^@@([^\n]+)@@$/)?.[1].trim();if(!quoted)return part;
    const from=change?linesBefore(base.get(change.path)||'',change.start):0,to=change?linesBefore(base.get(change.path)||'',Math.max(change.start,change.end-1)):0;
    const places:{path:string;line:number}[]=[];
    for(const [path,content] of base)content.split('\n').forEach((line,index)=>{
      if(line.trim()!==quoted&&!(quoted.length>5&&line.includes(quoted)))return;
      // The line being changed is not the "other" line the reason points at.
      if(change&&path===change.path&&index+1>=from&&index+1<=to)return;
      places.push({path,line:index+1});
    });
    const near=places.filter(place=>place.path===change?.path).sort((a,b)=>Math.abs(a.line-from)-Math.abs(b.line-from));
    return near[0]||places[0]||{code:quoted};
  });
}
export function PlaceLink({path,line,endLine,several,main}:{path:string;line:number;endLine?:number;several?:boolean;main?:boolean}) {
  const {t}=useTranslation();
  const text=endLine&&endLine>line?t('Lines {{line}}–{{end}}',{line,end:endLine}):t('Line {{line}}',{line});
  return <button type='button' className='az-place' title={t('Go to line {{line}} of {{file}}',{line,file:path})} onClick={event=>{event.stopPropagation();void goToSource({path,line});}}>{several&&!main?`${path} · `:''}{text}</button>;
}
export function Reason({text,base,change}:{text:string;base:Texts;change?:Change}) {
  return <>{reasonParts(text,base,change).map((part,index)=><Fragment key={index}>{typeof part==='string'?part:'code' in part?<code>{part.code}</code>:<PlaceLink {...part} several={part.path!==change?.path}/>}</Fragment>)}</>;
}
