import {curl,sourceLines} from '../../src/components/lab/paperShape';
const corners=[-50,70,0, 50,70,0, -50,-70,0, 50,-70,0];
test('a flat page stays flat, and only the lower right corner lifts',()=>{
  const out=[...corners];curl(corners,out,100,140,0);out.forEach((value,index)=>expect(value).toBeCloseTo(corners[index]));
  curl(corners,out,100,140,.5);
  expect(out.slice(0,3)).toEqual([-50,70,0]);expect(out[11]).toBeGreaterThan(5);expect(out[9]).toBeLessThan(50);expect(out[10]).toBeGreaterThan(-70);
});
test('the sheet underneath shows the template source, within the page',()=>{
  const rows=sourceLines('\\documentclass{article}\n\n\n% note\n'+'x'.repeat(25),10,5);
  expect(rows).toHaveLength(5);expect(rows[0][0]).toEqual({text:'\\documentc',kind:'command'});
  expect(rows.flat().every(part=>part.text.length<=10)).toBe(true);expect(rows.some(row=>row[0]?.kind==='comment')).toBe(true);
});
