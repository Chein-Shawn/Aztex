import {parseSynctex} from '../../src/utils/latexSynctexParser';
// One paragraph typed on source lines 5 and 6; TeX labels its boxes with line 7, where it ends.
const u=(pt:number)=>Math.round(pt*65781.76);
const text=['SyncTeX Version:1','Input:1:/work/./main.tex','Output:pdf','Magnification:1000','Unit:1','X Offset:0','Y Offset:0','Content:','{1',
`[1,7:${u(70)},${u(700)}:${u(400)},${u(650)},0`,
`(1,7:${u(70)},${u(100)}:${u(400)},${u(8)},${u(2)}`,`x1,7:${u(80)},${u(100)}`,`x1,5:${u(110)},${u(100)}`,`g1,5:${u(110)},${u(100)}`,`x1,5:${u(200)},${u(100)}`,`x1,6:${u(400)},${u(100)}`,')',
`(1,7:${u(70)},${u(112)}:${u(400)},${u(8)},${u(2)}`,`x1,6:${u(120)},${u(112)}`,`k1,7:${u(470)},${u(112)}`,')',
']','}1','Postamble:'].join('\n');
const map=parseSynctex(new TextEncoder().encode(text));
test('a click in a paragraph finds the line the word was typed on',()=>{
  expect(map.reverse(1,85,98)).toMatchObject({line:5});expect(map.reverse(1,115,98)).toMatchObject({file:'main.tex',line:5});expect(map.reverse(1,410,98)).toMatchObject({line:6});expect(map.reverse(1,130,110)).toMatchObject({line:6});
});
test('a source line is marked with one frame around the text it produced',()=>{
  const first=map.forward('main.tex',5)!;expect(first.rects).toHaveLength(1);expect(first.rects[0].y).toBeCloseTo(92,0);expect(first.rects[0].height).toBeCloseTo(10,0);
  expect(map.forward('main.tex',6)!.rects[0].height).toBeCloseTo(22,0);
});
