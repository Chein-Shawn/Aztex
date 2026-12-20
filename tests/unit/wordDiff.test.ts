import {diffWords} from '../../src/utils/lineDiff';

const text=(parts:{text:string;changed:boolean}[])=>parts.map(p=>p.text).join('');
const changed=(parts:{text:string;changed:boolean}[])=>parts.filter(p=>p.changed).map(p=>p.text).join('');

test('marks only the words that changed, not the whole line',()=>{
  const {removed,added}=diffWords('  \\toprule % header','  \\hline % header');
  expect(text(removed)).toBe('  \\toprule % header');
  expect(text(added)).toBe('  \\hline % header');
  expect(changed(removed)).toBe('\\toprule');
  expect(changed(added)).toBe('\\hline');
});

test('keeps a LaTeX command whole instead of splitting it into letters',()=>{
  const {added}=diffWords('\\begin{table}','\\begin{tabular}');
  expect(changed(added)).toBe('tabular');
});

test('an empty side yields no parts, and a wholly different line is all changed',()=>{
  expect(diffWords('','abc').removed).toEqual([]);
  expect(diffWords('','abc').added).toEqual([{text:'abc',changed:true}]);
  const {removed,added}=diffWords('aaa','bbb');
  expect(changed(removed)).toBe('aaa');
  expect(changed(added)).toBe('bbb');
});

test('identical lines report nothing as changed',()=>{
  const {removed,added}=diffWords('same line','same line');
  expect(changed(removed)).toBe('');
  expect(changed(added)).toBe('');
});
