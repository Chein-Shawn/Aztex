import {useMemo} from 'react';
import {diffLines} from '../../utils/lineDiff';
export default function TextDifference({before,after}:{before:string;after:string}){
  const lines=useMemo(()=>diffLines(before,after),[before,after]);
  return <pre className='az-text-diff' aria-label='修改差異：紅色刪除，綠色新增'>{lines.map((line,i)=><span key={i} className={`az-diff-${line.kind}`}>{line.kind==='skipped'?`… ${line.count} 行 …`:`${line.kind==='added'?'+':line.kind==='removed'?'-':' '} ${line.text}`}<br/></span>)}</pre>;
}
