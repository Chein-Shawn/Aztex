import {useEffect,useMemo,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {collapseUnchanged,diffLines,diffWords,type DiffLine,type WordPart} from '../../utils/lineDiff';

// A review view in the shape reviewers already know from VS Code: removals in
// red, additions in green, old and new line numbers in the gutter, unchanged
// stretches folded away, and the words that actually changed picked out inside
// a replaced line. It opens on the first change rather than at line 1, because
// the whole point is not to hunt for what the AI touched.

interface Row {line:DiffLine;parts?:WordPart[];hunk?:number;}

function build(before:string,after:string,context:number):{rows:Row[];hunks:number} {
  const collapsed=collapseUnchanged(diffLines(before,after),context);
  const rows:Row[]=collapsed.map(line=>({line}));
  // A replacement arrives as a run of removed lines followed by a run of added
  // ones. Pair them by position within the block, the way a diff viewer does,
  // so the k-th removed line is compared with the k-th added line and not with
  // whichever line happens to sit next to it.
  for(let index=0;index<rows.length;) {
    if(rows[index].line.kind!=='removed'){index++;continue;}
    let removedEnd=index;
    while(rows[removedEnd]?.line.kind==='removed')removedEnd++;
    let addedEnd=removedEnd;
    while(rows[addedEnd]?.line.kind==='added')addedEnd++;
    const pairs=Math.min(removedEnd-index,addedEnd-removedEnd);
    for(let k=0;k<pairs;k++) {
      const from=rows[index+k].line,to=rows[removedEnd+k].line;
      if(from.kind!=='removed'||to.kind!=='added')continue;
      const {removed,added}=diffWords(from.text,to.text);
      rows[index+k].parts=removed;rows[removedEnd+k].parts=added;
    }
    index=Math.max(addedEnd,index+1);
  }
  // Number the hunks so the reader can step through them.
  let hunks=0,inHunk=false;
  for(const row of rows) {
    const changed=row.line.kind==='added'||row.line.kind==='removed';
    if(changed&&!inHunk)hunks++;
    inHunk=changed;
    if(changed)row.hunk=hunks;
  }
  return {rows,hunks};
}

export default function TextDifference({before,after,autoFocus=true,firstLine=1,compact=false}:{before:string;after:string;autoFocus?:boolean;/** Number of the first line, for a part of a file. */firstLine?:number;/** Only the lines, for a short change. */compact?:boolean}) {
  const {t}=useTranslation();
  const [context,setContext]=useState(compact?1:3);
  const {rows,hunks}=useMemo(()=>build(before,after,context),[before,after,context]);
  const [hunk,setHunk]=useState(1);
  const scroller=useRef<HTMLDivElement>(null);

  // Not every environment implements scrollIntoView; the review must still render.
  const reveal=(index:number,behavior:ScrollBehavior)=>{
    const element=scroller.current?.querySelector(`[data-hunk="${index}"]`);
    if(element&&typeof (element as HTMLElement).scrollIntoView==='function')(element as HTMLElement).scrollIntoView({block:'center',behavior});
  };
  const show=(target:number)=>{
    const clamped=Math.min(Math.max(target,1),hunks||1);
    setHunk(clamped);
    reveal(clamped,'smooth');
  };
  // Open on the first change, not at the top of the file.
  useEffect(()=>{if(autoFocus&&!compact&&hunks)reveal(1,'auto');},[autoFocus,compact,hunks,before,after]);

  const added=rows.filter(row=>row.line.kind==='added').length;
  const removed=rows.filter(row=>row.line.kind==='removed').length;

  // An empty side is no line at all, not one empty line.
  const visible=rows.filter(({line})=>!(line.kind==='removed'&&!before)&&!(line.kind==='added'&&!after));
  return <div className={`az-diff${compact?' is-compact':''}`}>
    {!compact&&<div className='az-diff-bar'>
      <span className='az-diff-count'>
        <b className='az-diff-plus'>+{added}</b> <b className='az-diff-minus'>−{removed}</b>
        {hunks>0&&<span>{t('{{count}} changed sections',{count:hunks})}</span>}
      </span>
      {hunks>1&&<span className='az-diff-nav'>
        <button type='button' onClick={()=>show(hunk-1)} disabled={hunk<=1} aria-label={t('Previous change')}>↑</button>
        <span>{hunk}/{hunks}</span>
        <button type='button' onClick={()=>show(hunk+1)} disabled={hunk>=hunks} aria-label={t('Next change')}>↓</button>
      </span>}
      <button type='button' className='az-diff-context' onClick={()=>setContext(value=>value>=9999?3:9999)}>
        {t(context>=9999?'Collapse unchanged lines':'Show the whole file')}
      </button>
    </div>}
    <div className='az-diff-body' ref={scroller} role='region' aria-label={t('Suggested changes: red is removed, green is added')}>
      {visible.map((row,index)=>{
        const line=row.line;
        if(line.kind==='skipped')return <button type='button' className='az-diff-fold' key={index} onClick={()=>setContext(9999)}>{t('{{count}} unchanged lines',{count:line.count})}</button>;
        const sign=line.kind==='added'?'+':line.kind==='removed'?'−':' ';
        return <div className={`az-diff-row az-diff-${line.kind}`} key={index} data-hunk={row.hunk}>
          <span className='az-diff-num'>{line.kind==='added'?'':line.oldLine+firstLine-1}</span>
          <span className='az-diff-num'>{line.kind==='removed'?'':line.newLine+firstLine-1}</span>
          <span className='az-diff-sign' aria-hidden='true'>{sign}</span>
          <code>{row.parts
            ? row.parts.map((part,i)=>part.changed?<mark key={i}>{part.text}</mark>:<span key={i}>{part.text}</span>)
            : line.text||'\u00a0'}</code>
        </div>;
      })}
    </div>
  </div>;
}
