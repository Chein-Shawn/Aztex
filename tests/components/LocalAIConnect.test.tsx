import {render,screen,fireEvent,waitFor,act} from '@testing-library/react';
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
