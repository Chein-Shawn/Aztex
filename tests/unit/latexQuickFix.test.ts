import {proposeQuickFixes} from '../../src/components/lab/latexQuickFix';

const preamble='\\documentclass{article}\n\\begin{document}\n';

test('adds the package a known command needs',()=>{
  const content=`${preamble}\\includegraphics{a.png}\n\\end{document}\n`;
  const log='! Undefined control sequence.\nl.3 \\includegraphics\n                    {a.png}\n';
  const {fixes,edits}=proposeQuickFixes(log,[{path:'main.tex',content}]);
  expect(fixes).toHaveLength(1);
  expect(edits[0].content).toContain('\\usepackage{graphicx}');
  expect(edits[0].content.indexOf('\\usepackage{graphicx}')).toBeLessThan(edits[0].content.indexOf('\\begin{document}'));
});

test('does not add a package that is already loaded',()=>{
  const content=`\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}\n\\includegraphics{a.png}\n\\end{document}\n`;
  const log='! Undefined control sequence.\nl.4 \\includegraphics\n';
  expect(proposeQuickFixes(log,[{path:'main.tex',content}]).edits).toHaveLength(0);
});

test('corrects a close typo of a command the document already uses',()=>{
  const content=`${preamble}\\textbf{a}\n\\textbg{b}\n\\end{document}\n`;
  const log='! Undefined control sequence.\nl.4 \\textbg\n                 {b}\n';
  const {fixes,edits}=proposeQuickFixes(log,[{path:'main.tex',content}]);
  expect(fixes[0].reason).toBe('\\textbg → \\textbf');
  expect(edits[0].content).toContain('\\textbf{b}');
});

test('leaves a command the document defines itself alone',()=>{
  const content=`\\documentclass{article}\n\\newcommand{\\mycmd}[1]{#1}\n\\begin{document}\n\\mycmd{a}\n\\end{document}\n`;
  const log='! Undefined control sequence.\nl.4 \\mycmd\n';
  expect(proposeQuickFixes(log,[{path:'main.tex',content}]).edits).toHaveLength(0);
});

test('proposes nothing it cannot decide, leaving the AI path to it',()=>{
  const content=`${preamble}\\somethingnobodyknows{x}\n\\end{document}\n`;
  const log='! Undefined control sequence.\nl.3 \\somethingnobodyknows\n';
  const {fixes,edits}=proposeQuickFixes(log,[{path:'main.tex',content}]);
  expect(fixes).toHaveLength(0);
  expect(edits).toHaveLength(0);
});

test('returns nothing for a log with no errors',()=>{
  expect(proposeQuickFixes('',[{path:'main.tex',content:preamble}]).edits).toHaveLength(0);
});
