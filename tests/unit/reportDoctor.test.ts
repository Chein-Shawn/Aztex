import fs from 'fs';
import {diagnose,describeFindings,describeProblems,essentialLog,tally,type Problem} from '../../src/components/lab/reportDoctor';
import {proposeQuickFixes} from '../../src/components/lab/latexQuickFix';
import {explainProblem} from '../../src/components/lab/latexErrorHelp';
jest.mock('@/i18n',()=>({t:(key:string,vars?:Record<string,unknown>)=>key.replace(/\{\{?(\w+)\}?\}/g,(whole,name)=>vars&&name in vars?String(vars[name]):whole)}));
// What the real compiler said about reports broken on purpose; see scripts/dev/broken-reports.mjs.
const reports=JSON.parse(fs.readFileSync('tests/fixtures/broken-reports/reports.json','utf8')) as Record<string,{files:Record<string,string>;log:string}>;
const files=(name:string)=>Object.entries(reports[name].files).map(([path,content])=>({path,content}));
const look=(name:string)=>diagnose(reports[name].log,files(name));
const brief=(problem:Problem)=>`${problem.cosmetic?'look':problem.severity} ${problem.kind} ${problem.kind==='runaway'?'':problem.names.join('+')} @ ${problem.places.map(place=>`${place.path}:${place.line}`).join(' ')}`;
const expected:Record<string,string[]>={
  'citation-typo':['error citation smth2020 @ main.tex:7 main.tex:9','warning bib-entry chen2021 @ refs.bib:7'],
  'bibliography-name':['error file reference.bib @ main.tex:7','error citation smith2020 @ main.tex:5','warning other  @ main.tex:7'],
  'bibliography-syntax':['error bibliography  @ refs.bib:4','warning bib-entry smith2020 @ refs.bib:1'],
  'end-twice':['error ends-early 2 @ main.tex:6 main.tex:9'],
  'image-missing':['error file image3.png @ main.tex:7'],
  'reference-undefined':['error reference fig:plot @ main.tex:5 main.tex:7','error reference eq:one @ main.tex:5'],
  'label-twice':['warning label sec:a @ main.tex:5 main.tex:7'],
  'command-typo':['error command textbold @ main.tex:5','error command alhpa @ main.tex:7'],
  'package-missing':['error command toprule @ main.tex:5','error command bottomrule @ main.tex:5'],
  'package-unknown':['error file nosuchpackage.sty @ main.tex:4'],
  'environment-mismatch':['error other  @ main.tex:7'],
  'math-outside':['error other  @ main.tex:5'],
  'brace-open':['error runaway  @ main.tex:5'],
  'item-missing':['error other  @ main.tex:7'],
  'wide-line':['look box 254.47351 @ main.tex:7'],
  'character-missing':['error character 量+測+結+果 @ main.tex:7 main.tex:9'],
  'include-missing':['error file sections/method.tex @ main.tex:5'],
  'error-in-include':['error command undefinedthing @ sections/method.tex:4','error reference nowhere @ sections/method.tex:6'],
  'alignment':['error other  @ main.tex:6'],
  'document-open':['error stopped  @ main.tex:5'],
  'clean':[],
};
test('every broken report has an expectation',()=>expect(Object.keys(expected).sort()).toEqual(Object.keys(reports).sort()));
test.each(Object.keys(expected))('%s: one entry per mistake, at the line to repair',name=>{
  expect(look(name).map(brief)).toEqual(expected[name]);
  for(const problem of look(name))expect(explainProblem(problem,files(name)).explain).not.toMatch(/\{\{|undefined$/);
});
test('without the sources, the places the log gives are still used',()=>{
  expect(diagnose(reports['error-in-include'].log).map(problem=>problem.places)).toEqual([[{path:'sections/method.tex',line:4}],[{path:'sections/method.tex',line:6}]]);
});
test('a citation in a comment is not a place, and one key among several is',()=>{
  const log="LaTeX Warning: Citation `b' on page 1 undefined on input line 2.\n";
  expect(diagnose(log,[{path:'main.tex',content:'% \\cite{b}\n\\citep[see][p. 2]{a, b,c} \\% \\cite{bb}\n\\parencite{b}'}])[0].places.map(place=>place.line)).toEqual([2,3]);
});
test('hundreds of missing characters are one entry and never hide the citation',()=>{
  const noise=Array.from({length:900},(_,i)=>`Missing character: There is no ${'量測頻率'[i%4]} (U+91CF) in font [lmroman10-regular]:mapping=tex-text;!`).join('\n');
  const log=`LaTeX Warning: Citation \`x' on page 1 undefined on input line 1.\n\n${noise}\n`,problems=diagnose(log,[{path:'main.tex',content:'\\cite{x} 量測頻率'}]);
  expect(problems.map(problem=>problem.kind)).toEqual(['citation','character']);expect(problems[1].count).toBe(4);
  expect(essentialLog(log)).not.toContain('Missing character');
  expect(describeProblems(problems,[{path:'main.tex',content:'\\cite{x} 量測頻率'}]).length).toBeLessThan(600);
});
test('AI is told the cause: numbers, places, source and what was checked',()=>{
  const problems=look('citation-typo'),text=describeProblems(problems,files('citation-typo')),facts=describeFindings(problems,files('citation-typo'));
  expect(text).toMatch(/^Problems found/);expect(text).toContain('P1 [error]');expect(text).toContain('at main.tex:7, main.tex:9');expect(text).toContain('\\cite{smth2020}');
  expect(facts).toContain('Cited but not in the bibliography: smth2020');expect(facts).toContain('smith2020, chen2021');
  expect(describeFindings(look('end-twice'),files('end-twice'))).toContain('first of 2 \\end{document}');
});
test('errors and warnings are counted the way the list shows them',()=>expect(tally(look('citation-typo'))).toEqual({errors:1,warnings:1}));

describe('certain repairs',()=>{
  const repair=(name:string,extra:string[]=[])=>proposeQuickFixes(reports[name].log,files(name),[...Object.keys(reports[name].files),...extra]);
  // Each of these was compiled again with the real engine and no longer fails.
  test('a citation one slip away from a real key',()=>{
    const {changes,edits,repaired}=repair('citation-typo');
    expect(changes).toHaveLength(2);expect(edits[0].content).toContain('\\cite{smith2020,chen2021}');expect(changes[0].why).toContain('smth2020');expect(repaired.size).toBe(1);
  });
  test('keys that differ in a number are different papers',()=>{
    const log="LaTeX Warning: Citation `smith2021' on page 1 undefined on input line 1.\n";
    expect(proposeQuickFixes(log,[{path:'main.tex',content:'\\cite{smith2021}'},{path:'r.bib',content:'@article{smith2020,\n}'}]).changes).toHaveLength(0);
  });
  test('the only .bib file under another name',()=>expect(repair('bibliography-name').edits[0].content).toContain('\\bibliography{refs}'));
  test('of two .bib files, neither is guessed',()=>expect(repair('bibliography-name',['other.bib']).changes).toHaveLength(0));
  test('the extra \\end{document} goes, and the reason names the one that stays',()=>{
    const {changes,edits}=repair('end-twice');
    expect(edits[0].content.match(/\\end\{document\}/g)).toHaveLength(1);expect(edits[0].content).toMatch(/Second part[^]*\\end\{document\}/);expect(changes[0].why).toContain('line 9');
  });
  test('a second whole document after the first is left to the author',()=>{
    const content='\\documentclass{article}\n\\begin{document}\na\n\\end{document}\n\\documentclass{article}\n\\begin{document}\nb\n\\end{document}\n';
    expect(proposeQuickFixes('',[{path:'main.tex',content}]).changes).toHaveLength(0);
  });
  test('a picture under another folder or ending is found; one that is absent is not invented',()=>{
    expect(repair('image-missing',['figures/Image3.PNG']).edits[0].content).toContain('{figures/Image3.PNG}');
    expect(repair('image-missing').changes).toHaveLength(0);
  });
  test('one package line serves every command it defines',()=>{
    const {changes,repaired}=repair('package-missing');expect(changes).toHaveLength(1);expect(repaired.size).toBe(2);
  });
  test('a common command typed with two letters swapped',()=>expect(repair('command-typo').edits[0].content).toContain('$\\alpha$'));
});
