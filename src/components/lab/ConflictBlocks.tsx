import {useMemo,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {diff3Merge} from 'node-diff3';
export const unresolvedMerge=(text:string)=>/^<<<<<<< local$|^>>>>>>> remote$/m.test(text);
export default function ConflictBlocks({base,ours,theirs,onChange}:{base:string;ours:string;theirs:string;onChange:(value:string)=>void}){
  const {t}=useTranslation(),[choices,setChoices]=useState<Record<number,'ours'|'theirs'|'both'>>({});
  const segments=useMemo(()=>diff3Merge(ours.split('\n'),base.split('\n'),theirs.split('\n')),[base,ours,theirs]);
  function choose(index:number,value:'ours'|'theirs'|'both'){
    const next={...choices,[index]:value};setChoices(next);
    onChange(segments.flatMap((part,i)=>part.ok||(!part.conflict?[]:next[i]==='ours'?part.conflict.a:next[i]==='theirs'?part.conflict.b:next[i]==='both'?[...part.conflict.a,...part.conflict.b]:['<<<<<<< local',...part.conflict.a,'=======',...part.conflict.b,'>>>>>>> remote'])).join('\n'));
  }
  return <div className='az-conflict-blocks'><p>{t('Choose each conflicting block, then edit the combined result below. Non-conflicting edits are already included.')}</p>{segments.map((part,index)=>part.conflict&&<section key={index}><strong>{t('Conflicting block {{number}}',{number:segments.slice(0,index+1).filter(p=>p.conflict).length})}</strong><div className='lab-diff-columns'><pre>{part.conflict.a.join('\n')}</pre><pre>{part.conflict.b.join('\n')}</pre></div><div className='lab-actions'>{(['ours','theirs','both'] as const).map(action=><button type='button' className='az-button' key={action} aria-pressed={choices[index]===action} onClick={()=>choose(index,action)}>{t(action==='ours'?'Keep this local block':action==='theirs'?'Use this GitHub block':'Keep both blocks (local first)')}</button>)}</div></section>)}</div>;
}
