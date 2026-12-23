// One press from a list of problems to a set of repairs that has been tried.
//
// Certain repairs come first and need no AI. What remains goes to the reader's own
// AI with everything needed to judge it. Every step is compiled on a copy, and a
// step that does not help is dropped, so what the reader is shown works.
import {cleanPath,describeFindings,describeProblems,diagnose,essentialLog,isImage,tally,type DoctorFile,type Problem,type Tally} from './reportDoctor';
import {proposeQuickFixes} from './latexQuickFix';
import {addChange,applyChanges,changedText,linesBefore,type Change,type Texts} from './sourceChanges';
import type {ContractResult} from './aiEditContract';

export type RepairStep='checking'|'trying'|'asking'|'improving';
export interface RepairQuestion {files:DoctorFile[];problems:Problem[];report:string;log:string;giveUp:number;}
export interface TrialResult {log:string;pdf:boolean;}
export interface RepairNote {text:string;problems:Problem[];}
export interface RepairOptions {
  files:DoctorFile[];inventory:string[];log:string;pdf:boolean;
  /** Repair only these problems. */
  only?:string[];
  ask?(question:RepairQuestion):Promise<ContractResult>;
  trial?(texts:Texts):Promise<TrialResult|null>;
  onStep?(step:RepairStep):void;
  signal?:AbortSignal;
  /** The longest the reader waits, in milliseconds. */
  patience?:number;
}
export interface RepairResult {
  base:Texts;changes:Change[];
  /** What no edit can do: advice from AI, and files the author has to add. */
  notes:RepairNote[];
  explanation:string;
  before:Tally;
  /** Missing when the repairs could not be tried. */
  after?:Tally;
  /** Problems that are still there, with their place in the current text. */
  left:Problem[];
  /** AI proposed something that did not help when it was tried. */
  dropped:boolean;
  rejected:string[];
  asked:boolean;
  /** Why AI gave no answer, when certain repairs are shown without it. */
  failure?:unknown;
}

// Compared from left to right: a PDF at all, text that is cut off, the problems
// the reader asked about, then everything else.
type Score=number[];
const better=(a:Score,b:Score)=>{for(let i=0;i<a.length;i++)if(a[i]!==b[i])return a[i]<b[i];return false;};
const needsUpload=(problem:Problem)=>Boolean(problem.missingFile&&(isImage(problem.missingFile)||!/\.(sty|cls|bst|def|clo|cfg)$/i.test(problem.missingFile)));

// A line of the repaired text, as a line of the text the reader has now.
function originalLine(base:string,changes:Change[],line:number):number {
  const now=applyChanges(base,changes);let offset=0;
  for(let row=1;row<line;row++){const next=now.indexOf('\n',offset);if(next<0)break;offset=next+1;}
  let shift=0;
  for(const change of changes) {
    const from=change.start+shift;
    if(offset<from)break;
    if(offset<from+change.text.length)return linesBefore(base,change.start);
    shift+=change.text.length-(change.end-change.start);
  }
  return linesBefore(base,offset-shift);
}

export async function repairReport({files,inventory,log,pdf,only,ask,trial,onStep,signal,patience=90000}:RepairOptions):Promise<RepairResult> {
  const started=Date.now(),remaining=()=>patience-(Date.now()-started);
  const sources=files.map(file=>({path:cleanPath(file.path),content:file.content})),base:Texts=new Map(sources.map(file=>[file.path,file.content]));
  const first=diagnose(log,sources),wanted=(problem:Problem)=>!only||only.includes(problem.key);
  const known=new Set(first.map(problem=>problem.key));
  const texts=(changes:Change[])=>new Map([...base.keys()].map(path=>[path,changedText(base,changes,path)]));
  const score=(problems:Problem[],hasPdf:boolean):Score=>{
    const count=(test:(problem:Problem)=>boolean)=>problems.filter(test).length;
    return [hasPdf?0:1,count(problem=>problem.kind==='ends-early'),...(only?[count(wanted)]:[]),count(problem=>problem.severity==='error'),count(problem=>problem.severity==='warning'&&!problem.cosmetic),count(problem=>problem.cosmetic)];
  };
  interface State {changes:Change[];problems:Problem[];log:string;score:Score;tried:boolean;}
  const attempt=async(changes:Change[]):Promise<State>=>{
    signal?.throwIfAborted();
    const now=texts(changes),result=trial&&changes.length?await trial(now).catch(()=>null):null;
    signal?.throwIfAborted();
    if(!result)return {changes,problems:first,log,score:score(first,pdf),tried:false};
    const problems=diagnose(result.log,sources.map(file=>({...file,content:now.get(file.path)!})));
    return {changes,problems,log:result.log,score:score(problems,result.pdf),tried:true};
  };

  onStep?.('checking');
  const certain=proposeQuickFixes(log,sources,inventory,first.filter(wanted));
  let best:State={changes:[],problems:first,log,score:score(first,pdf),tried:false};
  if(certain.changes.length) {
    onStep?.('trying');
    const state=await attempt(certain.changes);
    // Untried, they are still worth showing: each rests on a fact in the files.
    if(!state.tried)best={...state,problems:first.filter(problem=>!certain.repaired.has(problem.key))};
    else if(!better(best.score,state.score))best=state;
  }

  const answers:ContractResult[]=[],aboutNotes:RepairNote[]=[];
  let dropped=false,current=best,failure:unknown;
  for(let round=0;ask&&round<2;round++) {
    // A missing picture cannot be written into the source, so it is not a question for AI.
    const from=current,open=from.problems.filter(problem=>wanted(problem)||!known.has(problem.key));
    const question=open.filter(problem=>!needsUpload(problem));
    if(!question.length||(round&&(!question.some(problem=>!problem.cosmetic)||remaining()<25000)))break;
    onStep?.(round?'improving':'asking');
    const now=[...texts(from.changes)].map(([path,content])=>({path,content}));
    const uploads=open.filter(needsUpload).map(problem=>problem.missingFile!);
    const report=[describeProblems(question,now),describeFindings(from.problems,now),
      ...(uploads.length?[`Aztex already asks the author to upload ${uploads.join(', ')}. Leave the lines that use them alone.`]:[]),
      ...(round?['The source below already contains your earlier edits. These problems remain after compiling it.']:[])].join('\n\n');
    let answer:ContractResult;
    try{answer=await ask({files:now,problems:question,report,log:essentialLog(from.log),giveUp:Math.max(10000,remaining()-5000)});}
    catch(error){if(signal?.aborted||!round&&!best.changes.length)throw error;if(!round)failure=error;break;}
    signal?.throwIfAborted();
    answers.push(answer);
    for(const note of answer.noteList??(answer.notes?[{text:answer.notes,problems:[]}]:[]))aboutNotes.push({text:note.text,problems:note.problems.flatMap(number=>question[number-1]?[question[number-1]]:[])});
    let changes=from.changes;
    // From the end of each file backwards, so earlier offsets stay right.
    for(const change of [...answer.changes].sort((a,b)=>b.start-a.start))changes=addChange(base,changes,{...change,path:cleanPath(change.path)});
    if(changes===from.changes)break;
    onStep?.('trying');
    const state=await attempt(changes);
    if(!state.tried){best={...state,problems:best.problems};break;}
    if(better(state.score,best.score)){best=state;dropped=false;}else dropped=true;
    current=state;
    if(!state.problems.some(problem=>!problem.cosmetic&&!needsUpload(problem)))break;
  }

  // Notes about something that is solved by now would only confuse.
  const open=new Set(best.problems.map(problem=>problem.key)),notes=aboutNotes.filter(note=>!note.problems.length||!best.tried||note.problems.some(problem=>open.has(problem.key)));
  const original=(problem:Problem):Problem=>({...problem,places:problem.places.map(place=>({path:place.path,line:best.tried?originalLine(base.get(place.path)||'',best.changes.filter(change=>change.path===place.path),place.line):place.line}))});
  for(const problem of best.problems.filter(problem=>wanted(problem)&&needsUpload(problem)))
    if(!notes.some(note=>note.problems.some(other=>other.key===problem.key)))notes.push({text:'',problems:[problem]});
  const noted=new Set(notes.flatMap(note=>note.problems.map(problem=>problem.key)));
  return {base,changes:best.changes,notes:notes.map(note=>({...note,problems:note.problems.map(problem=>original(best.problems.find(other=>other.key===problem.key)||problem))})),
    explanation:answers.map(answer=>answer.explanation).filter(Boolean)[0]||'',before:tally(first),after:best.tried?tally(best.problems):undefined,
    left:best.problems.filter(problem=>wanted(problem)&&!noted.has(problem.key)).map(original),dropped,rejected:answers.flatMap(answer=>answer.rejected),asked:answers.length>0,failure};
}
