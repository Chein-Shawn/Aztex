import {bibEntryAt} from '../../src/components/editor/bibEntry';
const text='@string{x = "y"}\n\n@article{first,\n  title = {A {Nested} title with \\} brace},\n  year = {2026}\n}\n\n@book{second, title={B}}\n';
test('finds the entry under the pointer, with nested and escaped braces',()=>{
  const first=bibEntryAt(text,text.indexOf('Nested'))!;expect(first.key).toBe('first');expect(text.slice(first.from,first.to)).toMatch(/^@article[\s\S]*2026\}\n\}$/);
  expect(bibEntryAt(text,text.indexOf('title={B}'))?.key).toBe('second');
});
test('between entries, and on a @string line, there is no entry',()=>{expect(bibEntryAt(text,3)).toBeUndefined();expect(bibEntryAt(text,text.indexOf('@book')-1)).toBeUndefined();});
