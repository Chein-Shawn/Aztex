import {parseMark,tokenIn} from '../../src/components/lab/shareLinks';
test('only a whole share link is taken from the address',()=>{
  const token='eyJhbGciOiJkaXIi..abc_DEF-123.xyz';expect(tokenIn(`#join:${token}`)).toBe(token);
  for(const other of ['','#yjs:1','#join:','#join:short',`#join:${token}/../x`,`#join:${token}<script>`])expect(tokenIn(other)).toBeUndefined();
});
test('marks in the repository say what kind of link they belong to and when it ends',()=>{
  expect(parseMark('refs/aztex/share/view-1798000000000-0123456789abcdef')).toEqual({mark:'aztex/share/view-1798000000000-0123456789abcdef',kind:'view',expires:1798000000000});
  for(const other of ['refs/heads/main','refs/aztex/share/own-1798000000000-0123456789abcdef','refs/aztex/share/view-1-0123456789abcdef'])expect(parseMark(other)).toBeUndefined();
});
