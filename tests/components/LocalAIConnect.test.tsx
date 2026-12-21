import {render,screen,fireEvent,waitFor,act,within} from '@testing-library/react';
import LocalAIConnect from '../../src/components/lab/LocalAIConnect';
import {compileResultService} from '../../src/services/CompileResultService';
import {cloudJSON} from '../../src/components/lab/cloudRuntime';
jest.mock('../../src/components/lab/localWorkspace',()=>({readWorkspaceText:jest.fn(),applyWorkspaceEdits:jest.fn()}));
jest.mock('react-i18next',()=>({useTranslation:()=>({t:(key:string)=>key})}));
jest.mock('@/i18n',()=>({t:(key:string)=>key}));
jest.mock('../../src/components/lab/latexQuickFix',()=>({proposeQuickFixes:()=>({fixes:[],edits:[]})}));
jest.mock('../../src/components/common/IconButton',()=>({__esModule:true,default:({label,onClick}:any)=><button type='button' onClick={onClick}>{label}</button>}));
jest.mock('../../src/components/common/Modal',()=>({__esModule:true,default:({isOpen,children}:any)=>isOpen?<section>{children}</section>:null}));
jest.mock('../../src/components/lab/cloudRuntime',()=>({cloudJSON:jest.fn().mockResolvedValue({}),cloudProject:()=>true}));
jest.mock('../../src/components/lab/cloudProjects',()=>({cloudText:async()=> 'Original source'}));
jest.mock('../../src/services/FileStoreService',()=>({fileStoreService:{getAllFiles:async()=>[{type:'file',path:'/main.tex'},{type:'file',path:'/photo.png'},{type:'file',path:'/.credentials.txt'}]}}));
test('compiler failure offers AI repair; reviewed edits alone trigger a new compile',async()=>{
  let repairBody:any;
  global.fetch=jest.fn(async(url:any,options:any)=>{if(String(url).endsWith('/repair'))repairBody=JSON.parse(options.body);return {ok:true,json:async()=>String(url).endsWith('/health')?{ok:true}:String(url).endsWith('/providers')?{codex:{installed:true}}:String(url).endsWith('/account')?{state:'ready'}:{explanation:'Added a missing brace',edits:[{path:'main.tex',base:'Original source',content:'Corrected source'}]}} as Response;});
  render(<LocalAIConnect id='report-id'/>);
  act(()=>compileResultService.publish({status:1,log:'Missing brace',logType:'latex',startedAt:Date.now()}));
  fireEvent.click(screen.getByText('Fix compilation with AI'));
  fireEvent.change(screen.getByLabelText('Temporary pairing code'),{target:{value:'temporary-pairing-token-for-test'}});
  await waitFor(()=>expect(screen.getByLabelText('Requested changes')).toBeEnabled());
  fireEvent.change(screen.getByLabelText('Requested changes'),{target:{value:'Repair the compile error'}});
  await waitFor(()=>expect(screen.getByText('Ask AI for suggested edits')).toBeEnabled());
  fireEvent.click(screen.getByText('Ask AI for suggested edits'));
  await screen.findByText('Added a missing brace');
  expect(repairBody.files).toEqual([{path:'main.tex',content:'Original source'}]);expect(repairBody.log).toBe('Missing brace');
  expect(cloudJSON).not.toHaveBeenCalledWith('/projects/report-id/patch',expect.anything());
  const compile=jest.fn();document.addEventListener('trigger-compile',compile);
  try{
    fireEvent.click(screen.getByText('Apply and recompile'));
    await waitFor(()=>expect(cloudJSON).toHaveBeenCalledWith('/projects/report-id/patch',{edits:[{path:'main.tex',base:'Original source',content:'Corrected source'}]}));
    await waitFor(()=>expect(compile).toHaveBeenCalledTimes(1));expect(compile.mock.calls[0][0].detail).toEqual({queue:true});
  }finally{document.removeEventListener('trigger-compile',compile);}
});

test("the browser's built-in model repairs with no pairing, no account and no network",async()=>{
  const fetchMock=jest.fn(async()=>({ok:false,json:async()=>({})} as Response));
  global.fetch=fetchMock as any;
  let asked='';
  (globalThis as any).LanguageModel={
    availability:async()=>'available',
    create:async()=>({prompt:async(text:string)=>{asked=text;return 'Loaded booktabs.\n<<<EDIT main.tex 1 1\n\\usepackage{booktabs}\nOriginal source\n<<<END';}}),
  };
  try {
    const {readWorkspaceText}=require('../../src/components/lab/localWorkspace');
    (readWorkspaceText as jest.Mock).mockResolvedValue('Original source');
    render(<LocalAIConnect id='report-id'/>);
    act(()=>compileResultService.publish({status:1,log:'! Undefined control sequence. \\toprule',logType:'latex',startedAt:Date.now()}));
    fireEvent.click(screen.getByText('Fix compilation with AI'));
    await waitFor(()=>expect(screen.getByText('Browser AI',{selector:'.az-ai-overview span'})).toBeVisible());
    // No helper to install: the Mac download step is not offered at all.
    expect(screen.queryByText('Download and start the assistant')).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'AI service'}));
    expect(screen.getByText('Use a local AI tool')).toBeVisible();
    fireEvent.click(screen.getByText('Use browser AI'));
    const run=await screen.findByText('Fix compilation with AI',{selector:'button.button.primary'});
    await waitFor(()=>expect(run).toBeEnabled());
    fireEvent.click(run);
    await screen.findByText('Loaded booktabs.');
    expect(asked).toContain('\\toprule');
    expect(asked).toContain('FILE main.tex');
    // The whole point: the report itself never left the browser. Background
    // probes for a paired helper may still fire, but none of them carries source.
    for(const [url,options] of fetchMock.mock.calls as any[]) {
      expect(String(url)).not.toContain('/repair');
      expect(String(options?.body??'')).not.toContain('Original source');
    }
  } finally {delete (globalThis as any).LanguageModel;}
});

test('the compiled PDF is offered only where it can actually be delivered',async()=>{
  global.fetch=jest.fn(async()=>({ok:false,json:async()=>({})} as Response)) as any;
  const pdf=new Uint8Array([0x25,0x50,0x44,0x46,0x2d,...new Array(2048).fill(0x20)]);
  (globalThis as any).LanguageModel={availability:async()=>'available',create:async()=>({prompt:async()=>'no change'})};
  try {
    render(<LocalAIConnect id='report-id'/>);
    act(()=>compileResultService.publish({status:1,log:'! Undefined control sequence.',logType:'latex',startedAt:Date.now(),pdf}));
    fireEvent.click(screen.getByText('Fix compilation with AI'));
    // Chrome's built-in model takes text only, so nothing is offered there.
    await waitFor(()=>expect(screen.getByText('Browser AI',{selector:'.az-ai-overview span'})).toBeVisible());
    expect(screen.queryByText(/Attach the compiled PDF/)).toBeNull();
  } finally {delete (globalThis as any).LanguageModel;}
});

test('a compile that produced no PDF never offers to attach one',async()=>{
  global.fetch=jest.fn(async()=>({ok:false,json:async()=>({})} as Response)) as any;
  (globalThis as any).LanguageModel={availability:async()=>'available',create:async()=>({prompt:async()=>'no change'})};
  try {
    render(<LocalAIConnect id='report-id'/>);
    act(()=>compileResultService.publish({status:1,log:'! Emergency stop.',logType:'latex',startedAt:Date.now()}));
    fireEvent.click(screen.getByText('Fix compilation with AI'));
    await waitFor(()=>expect(screen.getByText('Browser AI',{selector:'.az-ai-overview span'})).toBeVisible());
    expect(screen.queryByText(/Attach the compiled PDF/)).toBeNull();
  } finally {delete (globalThis as any).LanguageModel;}
});

test('the drawer closes while a request is still running, and on Escape',async()=>{
  // A model that never answers: the reader must not be trapped waiting for it.
  global.fetch=jest.fn(async()=>({ok:false,json:async()=>({})} as Response)) as any;
  (globalThis as any).LanguageModel={
    availability:async()=>'available',
    create:async()=>({prompt:()=>new Promise(()=>{}),destroy(){}}),
  };
  try {
    render(<LocalAIConnect id='report-id'/>);
    act(()=>compileResultService.publish({status:1,log:'! Undefined control sequence.',logType:'latex',startedAt:Date.now()}));
    fireEvent.click(screen.getByText('Fix compilation with AI'));
    await waitFor(()=>expect(screen.getByText('Browser AI',{selector:'.az-ai-overview span'})).toBeVisible());

    // Start a run that will never finish, then close out from under it. The
    // toolbar icon carries the same label, so take the one inside the drawer.
    const panel=within(screen.getByRole('dialog'));
    fireEvent.click(panel.getByRole('button',{name:'Fix compilation with AI'}));
    await panel.findByText('Preparing suggested edits…');

    fireEvent.click(screen.getByLabelText('Close'));
    expect(screen.queryByRole('dialog')).toBeNull();

    // And again, closing with the keyboard.
    fireEvent.click(screen.getByText('Fix compilation with AI'));
    await screen.findByRole('dialog');
    fireEvent.keyDown(document, {key:'Escape'});
    expect(screen.queryByRole('dialog')).toBeNull();
  } finally {delete (globalThis as any).LanguageModel;}
});

test('uses the workspace dock; a canceled late model reply cannot revive the review',async()=>{
  global.fetch=jest.fn(async()=>({ok:false,json:async()=>({})} as Response)) as any;
  let answer:((value:string)=>void)|undefined;
  (globalThis as any).LanguageModel={availability:async()=>'available',create:async()=>({prompt:()=>new Promise<string>(resolve=>{answer=resolve;}),destroy(){}})};
  const dock=document.createElement('div');dock.id='aztex-ai-dock';document.body.append(dock);
  try{
    render(<LocalAIConnect id='report-id'/>);
    act(()=>compileResultService.publish({status:1,log:'! Undefined control sequence.',logType:'latex',startedAt:Date.now()}));
    fireEvent.click(screen.getByRole('button',{name:'Fix compilation with AI'}));
    const panel=within(await screen.findByRole('dialog'));
    expect(dock).toContainElement(screen.getByRole('dialog'));
    await waitFor(()=>expect(panel.getByRole('button',{name:'Fix compilation with AI'})).toBeEnabled());
    fireEvent.click(panel.getByRole('button',{name:'Fix compilation with AI'}));
    await waitFor(()=>expect(answer).toBeDefined());
    fireEvent.click(panel.getByRole('button',{name:'Cancel request'}));
    await act(async()=>answer?.('Late repair\n<<<FILE main.tex\n<<<FIND\nOriginal source\n<<<REPLACE\nCorrected source\n<<<END'));
    expect(screen.queryByText('Late repair')).toBeNull();
    expect(screen.queryByRole('button',{name:'Apply and recompile'})).toBeNull();
    expect(panel.getByText('Request canceled. Your files are unchanged.')).toBeVisible();
    fireEvent.click(panel.getByRole('button',{name:'Close'}));
    expect(dock).toBeEmptyDOMElement();
  }finally{delete (globalThis as any).LanguageModel;dock.remove();}
});

test('closing during preparation prevents source from being sent to the helper',async()=>{
  const fetchMock=jest.fn(async(url:any)=>({ok:true,json:async()=>String(url).endsWith('/providers')?{codex:{installed:true}}:String(url).endsWith('/account')?{state:'ready'}:{ok:true}} as Response));global.fetch=fetchMock;
  render(<LocalAIConnect id='report-id'/>);
  act(()=>compileResultService.publish({status:1,log:'Missing brace',logType:'latex',startedAt:Date.now()}));
  fireEvent.click(screen.getByRole('button',{name:'Fix compilation with AI'}));
  fireEvent.change(screen.getByLabelText('Temporary pairing code'),{target:{value:'temporary-pairing-code-for-cancel-test'}});
  await waitFor(()=>expect(screen.getByLabelText('Requested changes')).toBeEnabled());
  fireEvent.change(screen.getByLabelText('Requested changes'),{target:{value:'Repair the error'}});
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button',{name:'Ask AI for suggested edits'}));
  fireEvent.click(screen.getByLabelText('Close'));
  await act(async()=>{await Promise.resolve();await Promise.resolve();});
  expect(fetchMock.mock.calls.some(([url])=>String(url).endsWith('/repair'))).toBe(false);
});
