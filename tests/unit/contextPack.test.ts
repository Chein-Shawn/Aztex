import {describePack,packSources} from '../../src/components/lab/contextPack';
const filler=(n:number)=>Array.from({length:n},(_,i)=>`Paragraph ${i+1} is ordinary text.`);
const body=['\\documentclass{article}','\\newcommand{\\mine}{x}','\\begin{document}',...filler(3000),'Bad \\mine \\fra{1}{2}',...filler(3000),'\\end{document}'];
const file={path:'main.tex',content:body.join('\n')},line=body.indexOf('Bad \\mine \\fra{1}{2}')+1;
const log=`(./main.tex\n! Undefined control sequence.\nl.${line} Bad \\mine \\fra\n                    {1}{2}\n)`;
test('a report that fits is sent whole',()=>{const pack=packSources([{path:'a.tex',content:'one\ntwo'}],'',1000);expect(pack.partial).toBe(false);expect(describePack(pack)).toBe('<<<FILE a.tex\none\ntwo');});
test('a long report keeps the error, the preamble and the definitions, and says what is hidden',()=>{
  const pack=packSources([file],log,6000),text=describePack(pack);
  expect(pack.partial).toBe(true);expect(text.length).toBeLessThan(6500);
  for(const wanted of ['\\documentclass{article}','\\newcommand{\\mine}{x}','Bad \\mine \\fra{1}{2}'])expect(text).toContain(wanted);
  expect(text).toMatch(/\[lines \d+-\d+ not shown\]/);expect(pack.files[0].content).toBe(file.content);
});
test('numbered text keeps the original line numbers',()=>{expect(describePack(packSources([file],log,6000),true)).toContain(`${line}: Bad \\mine`);});
test('a selection is what gets sent',()=>{expect(describePack(packSources([file],log,2000,{path:'main.tex',line:5000,endLine:5001}))).toContain(body[4999]);});
test('one enormous line cannot break the limit',()=>{expect(describePack(packSources([{path:'a.tex',content:`x\n${'y'.repeat(50000)}\nz`}],'',1000)).length).toBeLessThan(200);});
