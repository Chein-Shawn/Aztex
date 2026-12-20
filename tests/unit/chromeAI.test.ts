import {chromeAISupported,chromeAIState,chromeAIRepair,rankSources} from '../../src/components/lab/chromeAI';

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
    prompt:async(text:string)=>{seen=text;return 'Loaded booktabs.\n<<<FILE main.tex\n<<<FIND\n\\begin{document}\n<<<REPLACE\n\\usepackage{booktabs}\n\\begin{document}\n<<<END';},
  })});
  const result=await chromeAIRepair({files:[main],log:'! Undefined control sequence. \\toprule'});
  expect(result.edits).toHaveLength(1);
  expect(result.edits[0].content).toContain('\\usepackage{booktabs}');
  expect(seen).toContain('\\toprule');
  expect(seen).toContain('<<<FILE main.tex');
});

test('retries once when every block was refused, and keeps the reasons if it still fails',async()=>{
  const replies=['<<<FILE main.tex\n<<<FIND\nnot in the file\n<<<REPLACE\nx\n<<<END',
                 '<<<FILE main.tex\n<<<FIND\n\\toprule\n<<<REPLACE\n\\hline\n<<<END'];
  let calls=0;
  install({availability:async()=>'available',create:async()=>({prompt:async()=>replies[calls++]})});
  const fixed=await chromeAIRepair({files:[main],log:'error'});
  expect(calls).toBe(2);
  expect(fixed.edits[0].content).toContain('\\hline');

  calls=0;replies[1]='<<<FILE main.tex\n<<<FIND\nstill wrong\n<<<REPLACE\nx\n<<<END';
  install({availability:async()=>'available',create:async()=>({prompt:async()=>replies[calls++]})});
  const failed=await chromeAIRepair({files:[main],log:'error'});
  expect(failed.edits).toEqual([]);
  expect(failed.rejected).toHaveLength(2);
});

test('drops the least relevant files to stay inside the input quota, and always frees the session',async()=>{
  let destroyed=false,sent='';
  install({availability:async()=>'available',create:async()=>({
    inputQuota:100,
    measureInputUsage:async(text:string)=>text.length,
    prompt:async(text:string)=>{sent=text;return 'no change';},
    destroy:()=>{destroyed=true;},
  })});
  await chromeAIRepair({files:[main,extra],log:'! error in main.tex'});
  expect(sent).toContain('main.tex');
  expect(sent).not.toContain('Appendix');
  expect(destroyed).toBe(true);
});

test('says plainly when the browser has no built-in model',async()=>{
  await expect(chromeAIRepair({files:[main],log:''})).rejects.toThrow(/no built-in AI model/);
});
