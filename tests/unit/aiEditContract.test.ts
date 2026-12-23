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

describe('the second half of the answer: what no edit can fix',()=>{
  const files=[{path:'main.tex',content:'\\setCJKmainfont{Noto Serif CJK TC}\n\\begin{document}\nhi\n\\end{document}'}];

  test('notes and edits come back together, each in its own place',()=>{
    const result=parseContractReply([
      'The font is not available here.',
      '<<<FILE main.tex',
      '<<<FIND',
      '\\setCJKmainfont{Noto Serif CJK TC}',
      '<<<REPLACE',
      '\\setCJKmainfont{AR PL UMing TW}',
      '<<<END',
      '<<<NOTES',
      'Noto Serif CJK TC is not in this TeX distribution.',
      '',
      'Install it locally, or keep the substitute above.',
      '<<<END',
    ].join('\n'),files);
    expect(result.explanation).toBe('The font is not available here.');
    expect(result.edits).toHaveLength(1);
    expect(result.edits[0].content).toContain('AR PL UMing TW');
    expect(result.notes).toContain('not in this TeX distribution');
    expect(result.notes).toContain('Install it locally');
  });

  test('notes alone are a real answer, with no edit at all',()=>{
    const result=parseContractReply('I cannot fix this in the source.\n<<<NOTES\nThe engine must be xelatex.\n<<<END',files);
    expect(result.edits).toHaveLength(0);
    expect(result.notes).toBe('The engine must be xelatex.');
    expect(result.explanation).toBe('I cannot fix this in the source.');
  });

  test('notes before the edits are found just the same',()=>{
    const result=parseContractReply([
      '<<<NOTES','Upload the missing figure.','<<<END',
      '<<<FILE main.tex','<<<FIND','hi','<<<REPLACE','hello','<<<END',
    ].join('\n'),files);
    expect(result.notes).toBe('Upload the missing figure.');
    expect(result.edits).toHaveLength(1);
  });

  test('a forgotten closing marker still yields the notes',()=>{
    const result=parseContractReply([
      '<<<NOTES','The font is missing.',
      '<<<FILE main.tex','<<<FIND','hi','<<<REPLACE','hello','<<<END',
    ].join('\n'),files);
    expect(result.notes).toBe('The font is missing.');
    expect(result.edits).toHaveLength(1);
  });

  test('a reply with no notes reports an empty string, never undefined',()=>{
    const result=parseContractReply('Nothing to change.',files);
    expect(result.notes).toBe('');
  });

  test('the contract tells the model about both parts',()=>{
    expect(EDIT_CONTRACT).toContain('<<<NOTES');
    expect(EDIT_CONTRACT).toMatch(/cannot fix with an edit/);
  });
});

describe('each change has its own reason',()=>{
  const files=[{path:'main.tex',content:'\\begin{document}\nfirst\n\\end{document}\nsecond\n\\end{document}\n'}];
  test('two blocks are two changes, whose places come from the file',()=>{
    const {changes}=parseContractReply('Two mistakes.\n<<<FILE main.tex\n<<<WHY\nIt ends again at @@\\end{document}@@.\n<<<FIND\nfirst\n\\end{document}\n<<<REPLACE\nfirst\n<<<END\n<<<FILE main.tex\n<<<WHY\nTypo.\n<<<FIND\nsecond\n<<<REPLACE\nsecond part\n<<<END',files);
    expect(changes!.map(change=>[change.why,files[0].content.slice(change.start,change.end).trim()])).toEqual([['It ends again at @@\\end{document}@@.','\\end{document}'],['Typo.','second']]);
  });
  test('a reason after the edit, or closed by its own marker, still belongs to it',()=>{
    for(const reply of ['<<<FILE main.tex\n<<<FIND\nfirst\n<<<REPLACE\n1\n<<<END\n<<<WHY\nBecause.\n<<<END','<<<FILE main.tex\n<<<WHY\nBecause.\n<<<END\n<<<FIND\nfirst\n<<<REPLACE\n1\n<<<END'])
      expect(parseContractReply(reply,files).changes!.map(change=>change.why)).toEqual(['Because.']);
  });
  test('a note says which problems it is about',()=>{
    expect(parseContractReply('x\n<<<NOTES P2 P5\nUpload it.\n<<<END\n<<<NOTES\nIn general.\n<<<END',files).noteList).toEqual([{text:'Upload it.',problems:[2,5]},{text:'In general.',problems:[]}]);
  });
});
