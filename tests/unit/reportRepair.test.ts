import fs from 'fs';
import {repairReport,type RepairOptions} from '../../src/components/lab/reportRepair';
import {parseContractReply} from '../../src/components/lab/aiEditContract';
import {applyChanges} from '../../src/components/lab/sourceChanges';
jest.mock('@/i18n',()=>({t:(key:string,vars?:Record<string,unknown>)=>key.replace(/\{\{?(\w+)\}?\}/g,(whole,name)=>vars&&name in vars?String(vars[name]):whole)}));
const reports=JSON.parse(fs.readFileSync('tests/fixtures/broken-reports/reports.json','utf8'));
const report=(name:string)=>({files:Object.entries(reports[name].files as Record<string,string>).map(([path,content])=>({path,content})),inventory:Object.keys(reports[name].files),log:reports[name].log as string,pdf:reports[name].pdf as boolean});
// Stands in for the compiler: each unknown command and undefined key is reported.
const compile:NonNullable<RepairOptions['trial']>=async texts=>{
  const lines=texts.get('main.tex')!.split('\n'),log=lines.flatMap((line,index)=>[...line.matchAll(/\\(bad\w+)/g)].map(match=>`! Undefined control sequence.\nl.${index+1} ${line.slice(0,match.index!+match[0].length)}\n\n`)).join('');
  return {log:`(./main.tex\n${log})\n`,pdf:true};
};
const bad={files:[{path:'main.tex',content:'\\documentclass{article}\n\\begin{document}\n\\badone x\n\\badtwo y\n\\end{document}\n'}],inventory:['main.tex'],pdf:true};
const badLog=async()=>(await compile(new Map([['main.tex',bad.files[0].content]])))!.log;
const block=(find:string,put:string,why='why')=>`<<<FILE main.tex\n<<<WHY\n${why}\n<<<FIND\n${find}\n<<<REPLACE\n${put}\n<<<END\n`;

test('when certain repairs solve everything, AI is not asked',async()=>{
  const ask=jest.fn(),result=await repairReport({...report('end-twice'),ask,trial:async()=>({log:reports.clean.log,pdf:true})});
  expect(ask).not.toHaveBeenCalled();expect(result.before).toEqual({errors:1,warnings:0});expect(result.after).toEqual({errors:0,warnings:0});expect(result.left).toEqual([]);expect(result.changes).toHaveLength(1);
});
test('a missing picture becomes a task for the author, without asking AI',async()=>{
  const ask=jest.fn(),result=await repairReport({...report('image-missing'),ask});
  expect(ask).not.toHaveBeenCalled();expect(result.changes).toEqual([]);expect(result.notes[0].problems[0]).toMatchObject({missingFile:'image3.png',places:[{path:'main.tex',line:7}]});
});
test('what is left after the first answer is asked once more, and both reasons survive',async()=>{
  const log=await badLog(),replies=[block('\\badone x','x','first'),block('\\badtwo y','y','second')],seen:string[]=[];
  const result=await repairReport({...bad,log,trial:compile,ask:async question=>{seen.push(question.report);return parseContractReply(replies[seen.length-1],question.files);}});
  expect(seen).toHaveLength(2);expect(seen[0]).toContain('P2 [error]');expect(seen[1]).toContain('already contains your earlier edits');expect(seen[1]).not.toContain('badone');
  expect(result.changes.map(change=>change.why)).toEqual(['first','second']);expect(result.before.errors).toBe(2);expect(result.after!.errors).toBe(0);
  expect(applyChanges(bad.files[0].content,result.changes)).toContain('\nx\ny\n');
});
test('an answer that makes things worse is not shown, and the reader is told',async()=>{
  const result=await repairReport({...bad,log:await badLog(),trial:compile,ask:async question=>parseContractReply(block('\\badone x','\\badone \\badthree x'),question.files)});
  expect(result.changes).toEqual([]);expect(result.dropped).toBe(true);expect(result.left.map(problem=>problem.names[0])).toEqual(['badone','badtwo']);
});
test('problems that remain keep the line they have in the reader’s own text',async()=>{
  let round=0;const result=await repairReport({...bad,log:await badLog(),trial:compile,ask:async question=>parseContractReply(round++?'Nothing else.':block('\\badone x','a\nb\nc'),question.files)});
  expect(result.after!.errors).toBe(1);expect(result.left[0].places).toEqual([{path:'main.tex',line:4}]);
});
test('one problem can be repaired on its own',async()=>{
  const log=await badLog(),seen:string[]=[];
  const result=await repairReport({...bad,log,only:['command|badtwo|'],trial:compile,ask:async question=>{seen.push(question.report);return parseContractReply(block('\\badtwo y','y'),question.files);}});
  expect(seen).toHaveLength(1);expect(seen[0]).not.toContain('\\badone\n');expect(result.changes).toHaveLength(1);expect(result.left).toEqual([]);expect(result.after!.errors).toBe(1);
});
test('advice stays with the problem it names',async()=>{
  const result=await repairReport({...bad,log:await badLog(),trial:compile,ask:async question=>parseContractReply('Cannot tell.\n<<<NOTES P1\nAsk your teacher.\n<<<END',question.files)});
  expect(result.notes).toHaveLength(1);expect(result.notes[0].problems[0].names).toEqual(['badone']);expect(result.left.map(problem=>problem.names[0])).toEqual(['badtwo']);
});
test('without a compiler the proposal is shown untried',async()=>{
  const result=await repairReport({...bad,log:await badLog(),ask:async question=>parseContractReply(block('\\badone x','x'),question.files)});
  expect(result.after).toBeUndefined();expect(result.changes).toHaveLength(1);
});
test('canceling stops before the next request',async()=>{
  const control=new AbortController(),ask=jest.fn(async question=>{control.abort();return parseContractReply(block('\\badone x','x'),question.files);});
  await expect(repairReport({...bad,log:await badLog(),trial:compile,ask,signal:control.signal})).rejects.toBeDefined();expect(ask).toHaveBeenCalledTimes(1);
});
test('certain repairs are still offered when AI cannot answer',async()=>{
  const left='(./main.tex\n! Undefined control sequence.\nl.3 \\badone\n\n)\n',options={...report('end-twice'),trial:async()=>({log:left,pdf:true}),ask:async()=>{throw new Error('No key');}};
  const result=await repairReport({...options,log:options.log+left});
  expect(result.changes).toHaveLength(1);expect(result.failure).toEqual(new Error('No key'));expect(result.asked).toBe(false);expect(result.left).toHaveLength(1);
  await expect(repairReport({...bad,log:await badLog(),trial:compile,ask:options.ask})).rejects.toThrow('No key');
});
