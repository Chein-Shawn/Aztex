import {findClickedText} from '../../src/utils/sourceTextMatch';
const source=['第一句話說明實驗的目的。','第二句話說明\\textbf{實驗}的方法。','第三句話說明實驗的結果。','% 第一句話說明實驗的目的。','The wave travels along the guide. The load reflects part of it.'].join('\n');
const click=(text:string,word:string)=>({text,offset:text.indexOf(word)});
test('the clicked sentence wins over the line the map suggested',()=>{
  expect(findClickedText(source,3,click('第一句話說明實驗的目的。第二句話','第一'))).toEqual({line:1,column:0});
  expect(findClickedText(source,1,click('第二句話說明實驗的方法。','方法'))).toMatchObject({line:2});
});
test('it finds the sentence inside a long line',()=>{
  const place=findClickedText(source,1,click('along the guide. The load reflects part','reflects'))!;
  expect(place.line).toBe(5);expect(source.split('\n')[4].slice(place.column)).toMatch(/^reflects/);
});
test('too little text, or text that is not there, leaves the map in charge',()=>{
  expect(findClickedText(source,1,{text:'x=2',offset:0})).toBeNull();expect(findClickedText(source,1,{text:'完全不同的另一段文字',offset:3})).toBeNull();expect(findClickedText(source,1,{text:'。',offset:0})).toBeNull();
});
