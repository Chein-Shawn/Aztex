import {fireEvent,render,screen,waitFor} from '@testing-library/react';
import ShareReport from '../../src/components/lab/ShareReport';
import ShareButton from '../../src/components/lab/ShareButton';
import {cloudJSON} from '../../src/components/lab/cloudRuntime';
import {connectDraft} from '../../src/components/lab/connectDraft';
import {createLink} from '../../src/components/lab/shareLinks';
jest.mock('react-i18next',()=>({useTranslation:()=>({t:(key:string,values?:Record<string,string>)=>key.replace(/\{\{(\w+)\}\}/g,(_,name)=>values?.[name]??name)})}));
jest.mock('../../src/components/common/Modal',()=>({__esModule:true,default:({isOpen,title,children}:any)=>isOpen?<section aria-label={title}>{children}</section>:null}));
jest.mock('../../src/components/lab/WorkspaceChrome',()=>({__esModule:true,default:()=>null,WorkspaceIcon:()=>null}));
jest.mock('../../src/components/lab/cloudRuntime',()=>({cloudJSON:jest.fn(),LAB_API:'https://api.test'}));
jest.mock('../../src/components/lab/shareLinks',()=>({activeLinks:jest.fn(async()=>[]),createLink:jest.fn(),turnOffLink:jest.fn()}));
jest.mock('../../src/components/lab/peerRepository',()=>({peerReport:jest.fn()}));
jest.mock('../../src/components/lab/connectDraft',()=>({connectDraft:jest.fn(async()=>{})}));
const share=(owner:boolean)=>render(<ShareReport repo='a/b' title='B' owner={owner} prepare={async()=>{}} onClose={()=>{}}/>);
beforeEach(()=>jest.clearAllMocks());
test('the owner invites a person by name from the same place as the links',async()=>{
  (cloudJSON as jest.Mock).mockResolvedValue({state:'invited'});share(true);
  fireEvent.change(screen.getByPlaceholderText('GitHub username'),{target:{value:' friend '}});fireEvent.click(screen.getByText('Invite'));
  expect(await screen.findByText(/Invited friend/)).toBeInTheDocument();expect(cloudJSON).toHaveBeenCalledWith('/invite',{repo:'a/b',login:'friend'});
});
test('someone who does not own the report can still copy its address',async()=>{
  const writeText=jest.fn(async()=>{});Object.assign(navigator,{clipboard:{writeText}});share(false);
  expect(screen.queryByText('Invite')).toBeNull();fireEvent.click(screen.getByText('Copy report link'));
  expect(await screen.findByText('Copied')).toBeInTheDocument();expect(writeText).toHaveBeenCalledWith(expect.stringContaining('#report:a/b'));
});
test('a draft on this device is connected to GitHub before it is shared',async()=>{
  render(<ShareButton id='x' local/>);fireEvent.click(screen.getByRole('button',{name:'Share this report'}));fireEvent.click(screen.getByText('Connect GitHub'));
  await waitFor(()=>expect(connectDraft).toHaveBeenCalledWith('x'));
});
test('the single-machine edition offers no sharing',()=>{
  const runtime=jest.requireMock('../../src/components/lab/cloudRuntime');runtime.LAB_API='';
  try{const {container}=render(<ShareButton id='x' local/>);expect(container).toBeEmptyDOMElement();}finally{runtime.LAB_API='https://api.test';}
});
test('a failed backup cannot create or copy a share link',async()=>{
  const prepare=jest.fn(async()=>{throw new Error('backup failed');});
  render(<ShareReport repo='a/b' title='B' owner prepare={prepare} onClose={()=>{}}/>);
  fireEvent.click(screen.getAllByText('Copy link')[1]);
  expect(await screen.findByRole('alert')).toHaveTextContent('backup failed');expect(createLink).not.toHaveBeenCalled();
});
test('the share request carries the checked report revision',async()=>{
  (createLink as jest.Mock).mockResolvedValue({address:'https://test/#join:abc',kind:'view',mark:'m',expires:1});
  Object.assign(navigator,{clipboard:{writeText:jest.fn(async()=>{})}});
  render(<ShareReport repo='a/b' title='B' owner prepare={async()=>'checked-commit'} onClose={()=>{}}/>);
  fireEvent.click(screen.getAllByText('Copy link')[1]);
  await waitFor(()=>expect(createLink).toHaveBeenCalledWith('a/b','view','B','checked-commit'));
});
