// What a repair would do, one card per mistake: where, why, and the new text.
import {useState} from 'react';
import {useTranslation} from 'react-i18next';
import TextDifference from './TextDifference';
import UploadMissing from './UploadMissing';
import {PlaceLink,Reason} from './Reason';
import {explainProblem} from './latexErrorHelp';
import {linesLost,viewChange,type Change,type Texts} from './sourceChanges';
import type {DoctorFile,Problem,Tally} from './reportDoctor';
import type {RepairNote} from './reportRepair';

export interface ReviewedChange extends Change {selected:boolean;}
export interface Proposal {
  explanation:string;base:Texts;changes:ReviewedChange[];notes:RepairNote[];left:Problem[];
  before?:Tally;after?:Tally;dropped?:boolean;asked?:boolean;
}
export function ProblemPlaces({problem,several}:{problem:Problem;several:boolean}) {
  const {t}=useTranslation(),[all,setAll]=useState(false),shown=all?problem.places:problem.places.slice(0,3);
  if(!problem.places.length)return <span className='az-place-none'>{t('About the whole report')}</span>;
  return <span className='az-places'>{shown.map(place=><PlaceLink key={`${place.path}:${place.line}`} {...place} several={several}/>)}
    {problem.places.length>shown.length&&<button type='button' className='az-place' onClick={event=>{event.stopPropagation();setAll(true);}}>{t('{{count}} more',{count:problem.places.length-shown.length})}</button>}</span>;
}
function Card({change,base,several,onChange}:{change:ReviewedChange;base:Texts;several:boolean;onChange(next:Partial<ReviewedChange>):void}) {
  const {t}=useTranslation(),view=viewChange(base,change),lost=linesLost(base,change);
  return <section className={`az-repair${change.selected?'':' is-off'}`}>
    <header><label className='az-check'><input type='checkbox' checked={change.selected} onChange={event=>onChange({selected:event.target.checked})}/><span>{t(view.inserted?'Add':view.after?'Change':'Delete')}</span></label>
      <PlaceLink path={change.path} line={view.line} endLine={view.endLine} several={several}/></header>
    {change.why&&<p className='az-repair-why'><Reason text={change.why} base={base} change={change}/></p>}
    {lost>=5&&<p className='az-repair-caution' role='alert'>{t('This removes {{count}} lines of your text. Read it before applying.',{count:lost})}</p>}
    <TextDifference before={view.before} after={view.after} firstLine={view.line} compact/>
  </section>;
}
export default function RepairReview({proposal,files,onChange,onAsk}:{proposal:Proposal;files:DoctorFile[];onChange(index:number,next:Partial<ReviewedChange>):void;onAsk?():void}) {
  const {t}=useTranslation(),{base,changes,notes,left,before,after}=proposal;
  const several=files.filter(file=>/\.(tex|bib|sty|cls)$/i.test(file.path)).length>1;
  const important=left.filter(problem=>!problem.cosmetic),minor=left.length-important.length;
  return <>
    {before&&after&&<p className={`az-repair-result${after.errors?'':' is-good'}`}><strong>{t('Errors {{before}} → {{after}}',{before:before.errors,after:after.errors})}</strong><span>{t('Warnings {{before}} → {{after}}',{before:before.warnings,after:after.warnings})}</span><small>{t('Tried on a copy of your report')}</small></p>}
    {before&&!after&&changes.length>0&&<p className='az-fine-print'>{t('These changes have not been tried yet. Compile after applying to check them.')}</p>}
    {proposal.explanation&&<p className='az-ai-explanation'><Reason text={proposal.explanation} base={base}/></p>}
    {changes.map((change,index)=><Card key={index} change={change} base={base} several={several} onChange={next=>onChange(index,next)}/>)}
    {proposal.dropped&&<p className='az-fine-print'>{t('AI suggested more, but it did not help when tried, so it is not shown.')}</p>}
    {notes.length>0&&<section className='az-repair-yours'><h3>{t('What you need to do yourself')}</h3>{notes.map((note,index)=>{
      const [problem]=note.problems,help=problem&&explainProblem(problem,files),upload=note.problems.find(item=>item.missingFile&&!/\.(sty|cls|bst)$/i.test(item.missingFile))?.missingFile;
      return <div key={index}>{note.text?note.text.split(/\n{2,}/).map((paragraph,at)=><p key={at}><Reason text={paragraph} base={base}/></p>):help&&<p>{help.explain}</p>}
        <div className='az-repair-actions'>{problem&&<ProblemPlaces problem={problem} several={several}/>}{upload&&<UploadMissing name={upload}/>}</div></div>;
    })}</section>}
    {important.length>0&&<section className='az-repair-left'><h3>{t('Not solved yet')}</h3><ul>{important.map(problem=><li key={problem.key}><p>{explainProblem(problem,files).explain}</p><ProblemPlaces problem={problem} several={several}/></li>)}</ul></section>}
    {minor>0&&<p className='az-fine-print'>{t('{{count}} warnings about the look remain. The content is complete.',{count:minor})}</p>}
    {onAsk&&<button type='button' className='button az-ai-instead' onClick={onAsk}>{t('Ask AI about the rest')}</button>}
  </>;
}
