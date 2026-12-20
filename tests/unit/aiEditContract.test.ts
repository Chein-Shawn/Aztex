import {parseContractReply,describeSources,EDIT_CONTRACT} from '../../src/components/lab/aiEditContract';

const main={path:'main.tex',content:'\\documentclass{article}\n\\begin{document}\n\\toprule\nHello\n\\end{document}\n'};

test('applies a replacement and reports the explanation',()=>{
  const reply='Loaded booktabs so \\toprule is defined.\n<<<FILE main.tex\n<<<FIND\n\\begin{document}\n<<<REPLACE\n\\usepackage{booktabs}\n\\begin{document}\n<<<END\n';
  const result=parseContractReply(reply,[main]);
  expect(result.explanation).toBe('Loaded booktabs so \\toprule is defined.');
  expect(result.rejected).toEqual([]);
  expect(result.edits).toHaveLength(1);
  expect(result.edits[0].content).toContain('\\usepackage{booktabs}\n\\begin{document}');
  expect(result.edits[0].base).toBe(main.content);
});

test('backslashes survive without escaping, and a leading ./ in the path is accepted',()=>{
  const reply='<<<FILE ./main.tex\n<<<FIND\nHello\n<<<REPLACE\n\\textbf{Hello} \\\\ world\n<<<END';
  const result=parseContractReply(reply,[main]);
  expect(result.edits[0].content).toContain('\\textbf{Hello} \\\\ world');
});

test('refuses search text that is absent or ambiguous rather than guessing',()=>{
  const twice={path:'a.tex',content:'x\nsame\ny\nsame\n'};
  const absent=parseContractReply('<<<FILE a.tex\n<<<FIND\nmissing\n<<<REPLACE\nz\n<<<END',[twice]);
  expect(absent.edits).toEqual([]);
  expect(absent.rejected[0]).toMatch(/does not match/);
  const ambiguous=parseContractReply('<<<FILE a.tex\n<<<FIND\nsame\n<<<REPLACE\nz\n<<<END',[twice]);
  expect(ambiguous.edits).toEqual([]);
  expect(ambiguous.rejected[0]).toMatch(/more than once/);
});

test('refuses a file that is not part of the report',()=>{
  const result=parseContractReply('<<<FILE ../../etc/passwd\n<<<FIND\nHello\n<<<REPLACE\nz\n<<<END',[main]);
  expect(result.edits).toEqual([]);
  expect(result.rejected[0]).toMatch(/not part of this report/);
});

test('two edits to one file compose, and a no-op edit is dropped',()=>{
  const reply='<<<FILE main.tex\n<<<FIND\nHello\n<<<REPLACE\nBonjour\n<<<END\n<<<FILE main.tex\n<<<FIND\nBonjour\n<<<REPLACE\nSalut\n<<<END';
  const result=parseContractReply(reply,[main]);
  expect(result.edits).toHaveLength(1);
  expect(result.edits[0].content).toContain('Salut');
  const noop=parseContractReply('<<<FILE main.tex\n<<<FIND\nHello\n<<<REPLACE\nHello\n<<<END',[main]);
  expect(noop.edits).toEqual([]);
});

test('strips the code fence a model adds despite the contract',()=>{
  const reply='```\nFixed it.\n<<<FILE main.tex\n<<<FIND\nHello\n<<<REPLACE\nHi\n<<<END\n```';
  const result=parseContractReply(reply,[main]);
  expect(result.edits[0].content).toContain('Hi');
  expect(result.explanation).toBe('Fixed it.');
});

test('an explanation with no edit block is kept as the answer',()=>{
  const result=parseContractReply('I cannot tell which package defines this command.',[main]);
  expect(result.edits).toEqual([]);
  expect(result.explanation).toMatch(/cannot tell/);
});

test('the contract and the source listing use the same markers',()=>{
  expect(EDIT_CONTRACT).toContain('<<<FILE');
  expect(describeSources([main])).toBe(`<<<FILE main.tex\n${main.content}`);
});
