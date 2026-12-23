import {act,fireEvent,render,screen,waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AIAssistant from '../../src/components/lab/AIAssistant';
import {compileResultService} from '../../src/services/CompileResultService';
import {geminiRepair,connectGemini,GeminiError} from '../../src/components/lab/aiProviders/gemini';
import {applyWorkspaceEdits} from '../../src/components/lab/localWorkspace';
import {readWorkspaceText} from '../../src/components/lab/localWorkspace';
import {latexService} from '../../src/services/LaTeXService';
jest.mock('@/i18n',()=>({t:(key:string)=>key}));
jest.mock('react-i18next',()=>({useTranslation:()=>({t:(key:string,values?:any)=>key.replace(/\{\{(\w+)\}\}/g,(_,name)=>values?.[name]??'')})}));
jest.mock('../../src/components/lab/localWorkspace',()=>({readWorkspaceText:jest.fn(async()=>'Original source'),applyWorkspaceEdits:jest.fn(async()=>{})}));
jest.mock('../../src/components/lab/cloudRuntime',()=>({cloudJSON:jest.fn(),cloudProject:()=>false}));
jest.mock('../../src/components/lab/cloudProjects',()=>({cloudText:jest.fn()}));
jest.mock('../../src/services/LaTeXService',()=>({latexService:{trialCompile:jest.fn(async()=>null)}}));
jest.mock('../../src/hooks/useFileTree',()=>({useFileTree:()=>({uploadFiles:jest.fn(),createDirectory:jest.fn()})}));
jest.mock('../../src/components/common/WorkspaceMenu',()=>({__esModule:true,default:({label,children}:any)=><div aria-label={label}>{children}</div>}));
jest.mock('../../src/services/FileStoreService',()=>({fileStoreService:{getAllFiles:async()=>[{type:'file',path:'/main.tex'},{type:'file',path:'/photo.png'},{type:'file',path:'/.secret.txt'}]}}));
jest.mock('../../src/components/lab/aiProviders/gemini',()=>{
  const actual=jest.requireActual('../../src/components/lab/aiProviders/gemini');
  return {...actual,geminiRepair:jest.fn(),connectGemini:jest.fn()};
});
const repair=geminiRepair as jest.Mock,connect=connectGemini as jest.Mock,store='aztex-gemini-key';
const answer={explanation:'Added a missing brace',notes:'',rejected:[],partial:false,edits:[{path:'main.tex',base:'Original source',content:'Corrected source'}],changes:[{path:'main.tex',start:0,end:8,text:'Corrected',why:'A brace was missing'}]};
const fail=()=>act(()=>compileResultService.publish({status:1,log:'! Missing brace',logType:'latex',startedAt:Date.now()}));
// The first time, the note on what is sent is shown and a second press starts.
const openAndFix=()=>{fireEvent.click(screen.getByRole('button',{name:'Fix the error'}));fireEvent.click(screen.getByRole('button',{name:'Fix all problems'}));};
beforeEach(()=>{localStorage.clear();sessionStorage.clear();repair.mockReset().mockResolvedValue(answer);connect.mockReset();(applyWorkspaceEdits as jest.Mock).mockClear();(readWorkspaceText as jest.Mock).mockResolvedValue('Original source');(latexService.trialCompile as jest.Mock).mockResolvedValue(null);});

test('one press fixes, a second applies; nothing changes before that',async()=>{
  localStorage.setItem(store,'a-test-value-that-is-no-key');render(<AIAssistant id='r'/>);fail();
  openAndFix();
  await screen.findByText('Added a missing brace');
  const job=repair.mock.calls[0][0];expect(job.files).toEqual([{path:'main.tex',content:'Original source'}]);
  expect(job.log).toContain('Missing brace');expect(job.context).toContain('photo.png');expect(job.context).not.toContain('.secret');
  expect(applyWorkspaceEdits).not.toHaveBeenCalled();
  const compile=jest.fn();document.addEventListener('trigger-compile',compile);
  try{fireEvent.click(screen.getByRole('button',{name:'Apply and recompile'}));
    await waitFor(()=>expect(compile).toHaveBeenCalledTimes(1));
    expect(applyWorkspaceEdits).toHaveBeenCalledWith('r',[{path:'main.tex',base:'Original source',content:'Corrected source'}]);
    expect(screen.queryByRole('dialog')).toBeNull();
  }finally{document.removeEventListener('trigger-compile',compile);}
});
test('without a key, Fix opens the guide and carries on by itself once connected',async()=>{
  connect.mockImplementation(async()=>{localStorage.setItem(store,'a-test-value-that-is-no-key');window.dispatchEvent(new Event('aztex-gemini-change'));});
  render(<AIAssistant id='r'/>);fail();fireEvent.click(screen.getByRole('button',{name:'Fix the error'}));
  const field=await screen.findByLabelText('Gemini key');expect(repair).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Remember on this device')).toBeChecked();
  await userEvent.click(field);await userEvent.paste('AIzaSyntheticValueForTestsOnly00');
  await screen.findByText('Added a missing brace');expect(connect).toHaveBeenCalledTimes(1);expect(repair).toHaveBeenCalledTimes(1);
});
test('when Google is busy it says so and offers another try',async()=>{
  localStorage.setItem(store,'a-test-value-that-is-no-key');repair.mockRejectedValueOnce(new GeminiError('busy','Gemini is busy. Try again in a moment.'));
  render(<AIAssistant id='r'/>);fail();openAndFix();
  await screen.findByText('Gemini is busy. Try again in a moment.');fireEvent.click(screen.getByRole('button',{name:'Try again'}));
  await screen.findByText('Added a missing brace');
});
test('a key Google refuses is removed and asked for again',async()=>{
  localStorage.setItem(store,'a-test-value-that-is-no-key');repair.mockRejectedValueOnce(new GeminiError('invalid-key','refused'));
  render(<AIAssistant id='r'/>);fail();openAndFix();
  await screen.findByLabelText('Gemini key');expect(localStorage.getItem(store)).toBeNull();expect(screen.getByRole('status')).toHaveTextContent('refused');
});
test('closing abandons the request, and a late answer changes nothing',async()=>{
  localStorage.setItem(store,'a-test-value-that-is-no-key');let finish:(value:any)=>void=()=>{};repair.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
  render(<AIAssistant id='r'/>);fail();openAndFix();
  await waitFor(()=>expect(repair).toHaveBeenCalled());const {signal}=repair.mock.calls[0][0];
  fireEvent.click(screen.getByRole('button',{name:'Close'}));expect(signal.aborted).toBe(true);await act(async()=>finish(answer));
  expect(screen.queryByText('Added a missing brace')).toBeNull();
});
test('a certain repair needs no account, is tried on a copy, and names the line',async()=>{
  (readWorkspaceText as jest.Mock).mockResolvedValue('\\documentclass{article}\n\\begin{document}\n\\toprule\n\\end{document}\n');
  (latexService.trialCompile as jest.Mock).mockResolvedValue({status:0,log:'(./main.tex)',pdf:new Uint8Array(9)});
  render(<AIAssistant id='r'/>);act(()=>compileResultService.publish({status:0,errors:1,mainFile:'main.tex',log:'! Undefined control sequence.\nl.3 \\toprule\n',logType:'latex',startedAt:0,pdf:new Uint8Array(9)}));
  fireEvent.click(screen.getByRole('button',{name:'Fix the error'}));
  await screen.findByText('Errors 1 → 0');expect(repair).not.toHaveBeenCalled();expect(applyWorkspaceEdits).not.toHaveBeenCalled();
  expect(screen.getByText('Line 2')).toBeVisible();expect(screen.getByText('\\usepackage{booktabs}')).toBeVisible();
  expect((latexService.trialCompile as jest.Mock).mock.calls[0][1].get('main.tex')).toContain('\\usepackage{booktabs}');
});
test('changes can be left out one by one',async()=>{
  localStorage.setItem(store,'a-test-value-that-is-no-key');localStorage.setItem('aztex-ai-informed','1');
  (readWorkspaceText as jest.Mock).mockResolvedValue('one\ntwo\nthree');
  repair.mockResolvedValue({explanation:'Two things',notes:'',rejected:[],edits:[{}],changes:[{path:'main.tex',start:0,end:3,text:'1',why:'First reason'},{path:'main.tex',start:8,end:13,text:'3',why:'Second reason'}]});
  render(<AIAssistant id='r'/>);fail();
  // Once informed, one press is enough.
  fireEvent.click(screen.getByRole('button',{name:'Fix the error'}));await screen.findByText('First reason');
  fireEvent.click(screen.getAllByRole('checkbox')[0]);fireEvent.click(screen.getByRole('button',{name:'Apply and recompile'}));
  await waitFor(()=>expect(applyWorkspaceEdits).toHaveBeenCalledWith('r',[{path:'main.tex',base:'one\ntwo\nthree',content:'one\ntwo\n3'}]));
});
test('the list can ask for one problem, with the log it is showing',async()=>{
  localStorage.setItem(store,'a-test-value-that-is-no-key');localStorage.setItem('aztex-ai-informed','1');render(<AIAssistant id='r'/>);
  act(()=>{document.dispatchEvent(new CustomEvent('aztex-ai-fix-error',{detail:{log:'! Missing brace\n\nLaTeX Warning: Marginpar on page 1 moved.\n',keys:['other||Marginpar on page # moved.']}}));});
  await screen.findByText('Added a missing brace');expect(repair.mock.calls[0][0].report).toContain('Marginpar');expect(repair.mock.calls[0][0].report).not.toContain('Missing brace');
});
test('an answer that reaches outside the selection is refused',async()=>{
  localStorage.setItem(store,'a-test-value-that-is-no-key');repair.mockResolvedValue({...answer,edits:[{path:'main.tex',base:'Original source',content:'Changed source'}]});
  render(<AIAssistant id='r'/>);act(()=>{document.dispatchEvent(new CustomEvent('aztex-ai-selection',{detail:{projectId:'r',path:'/main.tex',base:'Original source',from:9,to:15,text:'source'}}));});
  fireEvent.change(screen.getByLabelText('What should change?'),{target:{value:'shorter'}});fireEvent.click(screen.getByRole('button',{name:'Ask AI'}));
  await screen.findByText('AI changed text outside your selection. Request a new proposal.');expect(repair.mock.calls[0][0].focus).toEqual({path:'main.tex',line:1,endLine:1});
});
