import {chromeAISupported,chromeAIState,chromeAIRepair,rankSources,parseLineReply} from '../../src/components/lab/chromeAI';

const main={path:'main.tex',content:'\\documentclass{article}\n\\begin{document}\n\\toprule\n\\end{document}\n'};
const extra={path:'appendix.tex',content:'Appendix\n'};
function install(model:any){(globalThis as any).LanguageModel=model;}
afterEach(()=>{delete (globalThis as any).LanguageModel;});

test('reports what this browser can do without throwing',async()=>{
  expect(chromeAISupported()).toBe(false);
  expect(await chromeAIState()).toBe('missing');
  install({availability:async()=>'downloadable'});
  expect(await chromeAIState()).toBe('downloadable');
  install({availability:async()=>{throw new Error('blocked by policy');}});
  expect(await chromeAIState()).toBe('unavailable');
  install({availability:async()=>'something-new'});
  expect(await chromeAIState()).toBe('unavailable');
});

test('puts the files named in the log first',()=>{
  const ranked=rankSources([extra,main,{path:'figures/plot.tex',content:''}],'! Undefined control sequence.\nl.3 appendix.tex missing');
  expect(ranked[0].path).toBe('appendix.tex');
  expect(ranked[1].path).toBe('main.tex');
});

test('turns a contract reply into a verified edit',async()=>{
  let seen='';
  install({availability:async()=>'available',create:async()=>({
    prompt:async(text:string)=>{seen=text;return 'Loaded booktabs.\n<<<EDIT main.tex 2 2\n\\usepackage{booktabs}\n\\begin{document}\n<<<END';},
  })});
  const result=await chromeAIRepair({files:[main],log:'! Undefined control sequence. \\toprule'});
  expect(result.edits).toHaveLength(1);
  expect(result.edits[0].content).toContain('\\usepackage{booktabs}');
  expect(seen).toContain('\\toprule');
  expect(seen).toContain('FILE main.tex');
});

test('retries once when every block was refused, and keeps the reasons if it still fails',async()=>{
  const replies=['<<<EDIT main.tex 99 99\nx\n<<<END',
                 '<<<EDIT main.tex 3 3\n\\hline\n<<<END'];
  let calls=0;
  install({availability:async()=>'available',create:async()=>({prompt:async()=>replies[calls++]})});
  const fixed=await chromeAIRepair({files:[main],log:'error'});
  expect(calls).toBe(2);
  expect(fixed.edits[0].content).toContain('\\hline');

  calls=0;replies[1]='<<<EDIT main.tex 0 99\nx\n<<<END';
  install({availability:async()=>'available',create:async()=>({prompt:async()=>replies[calls++]})});
  const failed=await chromeAIRepair({files:[main],log:'error'});
  expect(failed.edits).toEqual([]);
  expect(failed.rejected).toHaveLength(2);
});

test('shortens the source until it fits the input quota, and always frees the session',async()=>{
  let destroyed=false,sent='';
  install({availability:async()=>'available',create:async()=>({
    inputQuota:10000,
    measureInputUsage:async(text:string)=>text.length,
    prompt:async(text:string)=>{sent=text;return 'no change';},
    destroy:()=>{destroyed=true;},
  })});
  await chromeAIRepair({files:[main,{path:'long.tex',content:'Appendix text\n'.repeat(4000)}],log:'! error in main.tex'});
  expect(sent).toContain('FILE main.tex');
  expect(sent.length).toBeLessThanOrEqual(7000);
  expect(sent).toContain('not shown');
  expect(destroyed).toBe(true);
});

test('says plainly when the browser has no built-in model',async()=>{
  await expect(chromeAIRepair({files:[main],log:''})).rejects.toThrow(/no built-in AI model/);
});


test('line edits preserve CRLF, trailing newlines and original coordinates',()=>{
 const file={path:'main.tex',content:'a\r\nb\r\nc\r\n'};
 const result=parseLineReply('Fixed.\n<<<EDIT main.tex 1 1\nA\nextra\n<<<END\n<<<EDIT main.tex 3 3\nC\n<<<END',[file]);
 expect(result.edits[0]).toEqual({path:'main.tex',base:file.content,content:'A\r\nextra\r\nb\r\nC\r\n'});
 expect(parseLineReply('<<<EDIT main.tex 1 1\nA\n<<<END',[{path:'main.tex',content:'a'}]).edits[0].content).toBe('A');
});
test('refuses overlapping ranges, unknown paths and incomplete edits',()=>{
 expect(parseLineReply('<<<EDIT main.tex 2 3\nx\n<<<END\n<<<EDIT main.tex 3 3\ny\n<<<END',[main]).edits).toEqual([]);
 expect(parseLineReply('<<<EDIT ../secrets 1 1\nx\n<<<END',[main]).rejected).toHaveLength(1);
 expect(parseLineReply('<<<EDIT main.tex 1 1\nx',[main]).edits).toEqual([]);
});

test('refuses a single file exceeding the local model budget and frees the session',async()=>{
 const destroy=jest.fn(),prompt=jest.fn();install({create:async()=>({inputQuota:100,measureInputUsage:async()=>101,prompt,destroy})});
 await expect(chromeAIRepair({files:[main],log:''})).rejects.toThrow(/too long/);expect(prompt).not.toHaveBeenCalled();expect(destroy).toHaveBeenCalled();
});
