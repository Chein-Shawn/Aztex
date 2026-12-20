import {extensionPresent,extensionRepair,buildChatPrompt,EXTENSION_PROVIDERS} from '../../src/components/lab/extensionAI';

const main={path:'main.tex',content:'\\begin{document}\n\\toprule\n\\end{document}\n'};

// Stands in for the extension's content script on the Aztex page.
function fakeExtension(answer:(type:string,payload:any)=>any) {
  const listener=(event:MessageEvent)=>{
    const data=event.data;
    if(!data||data.channel!=='aztex-ai')return;
    const reply=answer(data.type,data.payload);
    if(reply===undefined)return;
    // jsdom's postMessage leaves event.source null, and the bridge rightly
    // refuses a message that did not come from this window, so dispatch it fully.
    window.dispatchEvent(new MessageEvent('message',{data:{channel:'aztex-ai-extension',id:data.id,reply},source:window as any,origin:window.location.origin}));
  };
  window.addEventListener('message',listener);
  return ()=>window.removeEventListener('message',listener);
}

test('reports no extension when nothing answers, without hanging',async()=>{
  await expect(extensionPresent(80)).resolves.toBe(false);
});

test('detects the extension when it answers a ping',async()=>{
  const stop=fakeExtension(type=>type==='ping'?{ready:true,version:'1.0.0'}:undefined);
  try{await expect(extensionPresent(500)).resolves.toBe(true);}finally{stop();}
});

test('sends the contract and the source, and verifies the reply',async()=>{
  let sent='';
  const stop=fakeExtension((type,payload)=>{
    if(type!=='repair')return undefined;
    sent=payload.prompt;
    return {reply:'Loaded booktabs.\n<<<FILE main.tex\n<<<FIND\n\\begin{document}\n<<<REPLACE\n\\usepackage{booktabs}\n\\begin{document}\n<<<END'};
  });
  try {
    const result=await extensionRepair('deepseek',[main],'! Undefined control sequence. \\toprule');
    expect(result.edits).toHaveLength(1);
    expect(result.edits[0].content).toContain('\\usepackage{booktabs}');
    expect(sent).toContain('<<<FILE main.tex');
    expect(sent).toContain('\\toprule');
  } finally {stop();}
});

test('asks again when the chat retyped the source instead of copying it',async()=>{
  const replies=['<<<FILE main.tex\n<<<FIND\nnot in the file\n<<<REPLACE\nx\n<<<END',
                 '<<<FILE main.tex\n<<<FIND\n\\toprule\n<<<REPLACE\n\\hline\n<<<END'];
  let calls=0;
  const stop=fakeExtension(type=>type==='repair'?{reply:replies[calls++]}:undefined);
  try {
    const result=await extensionRepair('gemini',[main],'error');
    expect(calls).toBe(2);
    expect(result.edits[0].content).toContain('\\hline');
  } finally {stop();}
});

test('surfaces an error from the extension instead of pretending it worked',async()=>{
  const stop=fakeExtension(type=>type==='repair'?{error:'Could not find the message box. Open the chat and sign in first.'}:undefined);
  try{await expect(extensionRepair('claude',[main],'error')).rejects.toThrow(/sign in first/);}finally{stop();}
});

test('refuses a provider the extension does not know',async()=>{
  await expect(extensionRepair('nonesuch',[main],'')).rejects.toThrow(/Unknown AI provider/);
  expect(Object.keys(EXTENSION_PROVIDERS)).toEqual(['deepseek','gemini','chatgpt','claude']);
});

test('the prompt carries the contract, the request and the log tail',()=>{
  const prompt=buildChatPrompt([main],'x'.repeat(9000)+'END OF LOG','Tighten the abstract');
  expect(prompt).toContain('<<<FILE relative/path.tex');
  expect(prompt).toContain('Request: Tighten the abstract');
  expect(prompt).toContain('END OF LOG');
  expect(prompt.length).toBeLessThan(9000);
});
