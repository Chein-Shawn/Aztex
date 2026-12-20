import {explainLatexError} from '../../src/components/lab/latexErrorHelp';
jest.mock('@/i18n',()=>({t:(key:string,vars?:Record<string,string>)=>vars?key.replace(/\{\{(\w+)\}\}/g,(_,name)=>String(vars[name])):key}));

const help=(fullMessage:string,lineContent?:string)=>explainLatexError({message:fullMessage.split('\n')[0],fullMessage,lineContent});

test('names the package behind an undefined command and marks it repairable',()=>{
  const result=help('! Undefined control sequence.','\\toprule');
  expect(result?.explain).toContain('\\toprule');
  expect(result?.packageName).toBe('booktabs');
  expect(result?.hint).toContain('\\usepackage{booktabs}');
  expect(result?.mechanical).toBe(true);
});

test('an unknown command with no known package is explained but not promised a fix',()=>{
  const result=help('! Undefined control sequence.','\\mycommand');
  expect(result?.explain).toContain('\\mycommand');
  expect(result?.packageName).toBeUndefined();
  expect(result?.mechanical).toBe(false);
  expect(result?.hint).toMatch(/typo/);
});

test('an undefined environment points at the package that defines it',()=>{
  const result=help('! LaTeX Error: Environment algorithm undefined.');
  expect(result?.packageName).toBe('algorithm');
  expect(result?.mechanical).toBe(true);
});

test('a mismatched environment names both ends',()=>{
  const result=help('! LaTeX Error: \\begin{itemize} on input line 5 ended by \\end{enumerate}.');
  expect(result?.explain).toContain('itemize');
  expect(result?.explain).toContain('enumerate');
  expect(result?.hint).toContain('\\end{itemize}');
  expect(result?.mechanical).toBe(true);
});

test('a missing .sty is explained differently from a missing figure',()=>{
  expect(help("! LaTeX Error: File `siunitx.sty' not found.")?.hint).toMatch(/package or document class/);
  expect(help("! LaTeX Error: File `figures/plot.png' not found.")?.hint).toMatch(/uploaded/);
});

test('covers the classic TeX messages that say nothing to a report author',()=>{
  expect(help('! Missing $ inserted.')?.hint).toMatch(/\$ … \$/);
  expect(help('! Too many }\'s.')?.explain).toMatch(/braces/);
  expect(help('Runaway argument?')?.explain).toMatch(/never closed/);
  expect(help('! LaTeX Error: Missing \\begin{document}.')?.hint).toMatch(/preamble/);
  expect(help('! Package Unicode character 中 (U+4E2D)')?.hint).toMatch(/XeLaTeX/);
  expect(help('LaTeX Warning: Citation `smith2020\' undefined')?.hint).toMatch(/second compile/);
  expect(help('LaTeX Warning: Reference `fig:one\' undefined')?.hint).toMatch(/\\label/);
  expect(help("! LaTeX Error: Something's wrong--perhaps a missing \\item.")?.explain).toMatch(/list environment/);
  expect(help('! Missing number, treated as zero.')?.explain).toMatch(/number was expected/);
  expect(help('! Emergency stop.')?.hint).toMatch(/first error above/);
});

test('a package error quotes the package and its own words',()=>{
  const result=help('! Package biblatex Error: Incompatible package: natbib.');
  expect(result?.explain).toContain('biblatex');
  expect(result?.explain).toContain('Incompatible package: natbib.');
});

test('overfull and underfull boxes are marked as not breaking the build',()=>{
  expect(help('Overfull \\hbox (12pt too wide)')?.hint).toMatch(/does not break the build/);
  expect(help('Underfull \\hbox (badness 10000)')?.hint).toMatch(/does not break the build/);
});

test('an unrecognised message gets no invented explanation',()=>{
  expect(help('! Some message TeX has never printed.')).toBeUndefined();
});

test('braces survive interpolation: a directive is never printed as a placeholder',()=>{
  const all=[
    help('! Undefined control sequence.','\\toprule'),
    help('! LaTeX Error: Environment algorithm undefined.'),
    help('! LaTeX Error: \\begin{itemize} on input line 5 ended by \\end{enumerate}.'),
  ];
  for(const result of all) {
    const text=`${result?.explain} ${result?.hint}`;
    expect(text).not.toMatch(/\{\{/);
    expect(text).not.toMatch(/\}\}/);
  }
  expect(help('! Undefined control sequence.','\\toprule')?.hint).toContain('\\usepackage{booktabs}');
  expect(help('! LaTeX Error: Environment algorithm undefined.')?.explain).toContain('\\begin{algorithm}');
});
