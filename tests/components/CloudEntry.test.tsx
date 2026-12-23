import {fireEvent,render,screen,waitFor} from '@testing-library/react';
import CloudEntry from '../../src/components/lab/CloudEntry';
import {cloudJSON,CloudError} from '../../src/components/lab/cloudRuntime';
import {openCloudProject} from '../../src/components/lab/cloudProjects';
import {ReportSetupError} from '../../src/components/lab/reportProgress';

const id='00000000-0000-4000-8000-00000000002a';
jest.mock('react-i18next',()=>{const t=(key:string)=>key;return {useTranslation:()=>({t})};});
jest.mock('@/i18n',()=>({__esModule:true,t:(key:string)=>key,default:{changeLanguage:jest.fn(async()=>{}),language:'en'}}));
jest.mock('../../src/App',()=>({__esModule:true,default:()=><p>App {location.hash}</p>}));
jest.mock('../../src/components/lab/StartReport',()=>({__esModule:true,default:()=><p>Templates</p>}));
jest.mock('../../src/components/lab/SharedView',()=>({__esModule:true,default:()=>null}));
jest.mock('../../src/components/lab/InvitePage',()=>({__esModule:true,default:()=>null}));
jest.mock('../../src/components/lab/WorkspaceChrome',()=>({__esModule:true,default:({children}:any)=><div>{children}</div>,WorkspaceIcon:()=>null}));
jest.mock('../../src/services/AuthService',()=>({authService:{cacheLocalIdentity:jest.fn(async()=>{}),cacheGithubIdentity:jest.fn(async()=>{})}}));
jest.mock('../../src/components/lab/peerRepository',()=>({enablePeerRepositories:jest.fn()}));
jest.mock('../../src/components/lab/localWorkspace',()=>({createLocalWorkspace:jest.fn()}));
jest.mock('../../src/components/lab/cloudProjects',()=>({openCloudProject:jest.fn()}));
jest.mock('../../src/components/lab/cloudRuntime',()=>({...jest.requireActual('../../src/components/lab/cloudRuntime'),cloudJSON:jest.fn()}));
const open=openCloudProject as jest.Mock,service=cloudJSON as jest.Mock;
const signedIn=async(path:string)=>path==='/health'?{configured:true,mode:'peer'}:{id:'7',login:'student',appSlug:'test'};
beforeEach(()=>{jest.clearAllMocks();localStorage.clear();sessionStorage.clear();history.replaceState(null,'','/');});

test('someone who was signed in sees the check, never the page for visitors',async()=>{
  localStorage.setItem('aztex-signed-in','1');let answer!:(value:unknown)=>void;
  service.mockImplementation((path:string)=>path==='/health'?signedIn(path):new Promise(done=>{answer=done;}));
  render(<CloudEntry/>);
  expect(screen.getByText('Checking your sign-in')).toBeInTheDocument();expect(screen.queryByText('Templates')).toBeNull();
  await waitFor(()=>expect(answer).toBeDefined());answer({id:'7',login:'student',appSlug:'test'});
  expect(await screen.findByText(/^App/)).toBeInTheDocument();
});
test('an expired sign-in returns to the templates',async()=>{
  localStorage.setItem('aztex-signed-in','1');
  service.mockImplementation(async(path:string)=>{if(path==='/health')return signedIn(path);throw new CloudError(401,'Sign in');});
  render(<CloudEntry/>);expect(await screen.findByText('Templates')).toBeInTheDocument();expect(localStorage.getItem('aztex-signed-in')).toBeNull();
});
test('continuing a report left by another device ends in the editor, not in the report list',async()=>{
  history.replaceState(null,'','/#report:student/report');service.mockImplementation(signedIn);
  open.mockRejectedValueOnce(new ReportSetupError('Another device is preparing this report.',{stage:'read'},Date.now()+60000,409,'reserved')).mockResolvedValueOnce({id});
  render(<CloudEntry/>);fireEvent.click(await screen.findByRole('button',{name:'Continue here'}));
  expect(await screen.findByText(`App #yjs:${id}`)).toBeInTheDocument();expect(open.mock.calls[1][4]).toMatchObject({takeover:true});
});
test('a report that will not open is not tried again on the next visit, and the way out leads to the list',async()=>{
  history.replaceState(null,'','/#report:student/report');service.mockImplementation(signedIn);open.mockRejectedValue(new Error('No connection'));
  render(<CloudEntry/>);expect(await screen.findByText('This report did not open')).toBeInTheDocument();expect(sessionStorage.getItem('vocaldive-pending-report')).toBeNull();
});
