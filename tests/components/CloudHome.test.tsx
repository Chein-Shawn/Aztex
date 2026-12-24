import {render,screen,fireEvent,waitFor,within} from '@testing-library/react';
import CloudHome from '../../src/components/lab/CloudHome';
import {cloudJSON,cloudRuntime} from '../../src/components/lab/cloudRuntime';
import {openCloudProject} from '../../src/components/lab/cloudProjects';
import {listReportRepositories,repositoryCapabilities,createReportRepository} from '../../src/components/lab/repositoryService';
import {OpeningCancelled,ReportSetupError} from '../../src/components/lab/reportProgress';
import {saveWorkspaceIntent,readWorkspaceIntent} from '../../src/components/lab/workspaceFlow';
let mockDraft:any;
jest.mock('../../src/components/lab/reportDraft',()=>({...jest.requireActual('../../src/components/lab/reportDraft'),activeReportDraft:jest.fn(async()=>mockDraft),clearReportDraft:jest.fn(async()=>{mockDraft=undefined;}),seedDraft:jest.fn(),saveReportDraft:jest.fn(async(value:any)=>{mockDraft={...value,id:'draft-id',created:Date.now()};return mockDraft;})}));
jest.mock('react-i18next',()=>({useTranslation:()=>({t:(key:string)=>key})}));
jest.mock('../../src/components/lab/cloudProjects',()=>({openCloudProject:jest.fn()}));
jest.mock('../../src/components/lab/cloudRuntime',()=>({...jest.requireActual('../../src/components/lab/cloudRuntime'),cloudJSON:jest.fn()}));
jest.mock('../../src/components/lab/repositoryService',()=>({...jest.requireActual('../../src/components/lab/repositoryService'),listReportRepositories:jest.fn(),repositoryCapabilities:jest.fn(),listSelectableRepositories:jest.fn().mockResolvedValue([]),createReportRepository:jest.fn()}));
jest.mock('../../src/components/lab/WorkspaceChrome',()=>({__esModule:true,default:({children}:any)=><div>{children}</div>,WorkspaceIcon:()=>null}));
jest.mock('../../src/components/common/Modal',()=>({__esModule:true,default:({isOpen,title,children}:any)=>isOpen?<section aria-label={title}>{children}</section>:null}));
const repo={id:1,name:'report',full_name:'student/report',private:true};
beforeEach(()=>{
  jest.clearAllMocks();sessionStorage.clear();localStorage.clear();history.replaceState(null,'','/');
  mockDraft=undefined;
  cloudRuntime.user={id:'1',login:'student',appSlug:'app'};
  (listReportRepositories as jest.Mock).mockResolvedValue({repositories:[repo],installationCount:1});
  (repositoryCapabilities as jest.Mock).mockResolvedValue({canCreate:true,owner:'owner'});
  (openCloudProject as jest.Mock).mockResolvedValue({id:'project-id'});
  (cloudJSON as jest.Mock).mockResolvedValue({invitations:[]});
});
test('a pending invitation is accepted inside Aztex and the report list refreshes',async()=>{
  (cloudJSON as jest.Mock).mockImplementation(async(path:string)=>path==='/invitations'?{invitations:[{id:909,full_name:'owner/shared',inviter:'owner'}]}:{ok:true});
  (listReportRepositories as jest.Mock).mockResolvedValueOnce({repositories:[],installationCount:1}).mockResolvedValue({repositories:[{id:2,name:'shared',full_name:'owner/shared',private:true}],installationCount:1});
  render(<CloudHome onOpenProject={jest.fn()} onLogout={()=>{}}/>);
  const panel=await screen.findByLabelText('Report invitations');
  await within(panel).findByText('owner/shared');
  expect(within(panel).getByText('Invited by {{login}}')).toBeTruthy();
  fireEvent.click(within(panel).getByText('Join this report'));
  await waitFor(()=>expect(cloudJSON).toHaveBeenCalledWith('/invitations/909',{}));
  await waitFor(()=>expect(screen.queryByText('Join this report')).toBeNull());
  await screen.findByRole('button',{name:'shared'});
});
test('verified authorization return automatically opens the chosen report once',async()=>{
  saveWorkspaceIntent({kind:'connect',repository:repo.full_name});history.replaceState(null,'','/?installation_id=1');const open=jest.fn();
  render(<CloudHome onOpenProject={open} onLogout={()=>{}}/>);
  await waitFor(()=>expect(open).toHaveBeenCalledTimes(1));expect(openCloudProject).toHaveBeenCalledWith(repo.full_name,expect.any(Function),undefined,undefined,expect.any(Object));expect(readWorkspaceIntent()).toBeNull();
});
test('return parameters cannot open an unauthorized report',async()=>{
  saveWorkspaceIntent({kind:'connect',repository:'other/private'});history.replaceState(null,'','/?installation_id=1');
  render(<CloudHome onOpenProject={jest.fn()} onLogout={()=>{}}/>);
  await screen.findByLabelText('GitHub projects');expect(openCloudProject).not.toHaveBeenCalled();
});
test('failed initial opening retries the already created repository without creating a duplicate',async()=>{
  (createReportRepository as jest.Mock).mockResolvedValue(repo);(openCloudProject as jest.Mock).mockRejectedValueOnce(new Error('Network interrupted')).mockResolvedValue({id:'id'});
  render(<CloudHome onOpenProject={jest.fn()} onLogout={()=>{}}/>);await screen.findByRole('button',{name:'report'});
  fireEvent.click(screen.getByText('New report'));
  fireEvent.click(screen.getAllByText('Start editing')[0]);await screen.findByRole('alert');
  fireEvent.click(screen.getByText('Open created report'));await waitFor(()=>expect(openCloudProject).toHaveBeenCalledTimes(2));
  expect(createReportRepository).toHaveBeenCalledTimes(1);
});
test('missing app permission leaves existing projects usable and disables creation honestly',async()=>{
  (repositoryCapabilities as jest.Mock).mockResolvedValue({canCreate:false,owner:'owner'});
  render(<CloudHome onOpenProject={jest.fn()} onLogout={()=>{}}/>);await screen.findByRole('button',{name:'report'});fireEvent.click(screen.getByText('New report'));
  fireEvent.click(screen.getAllByText('Start editing')[0]);
  expect(await screen.findByText('Create private report')).toBeDisabled();expect(screen.getByText('Use an existing project')).toBeEnabled();
});
test('a report chosen before sign-in creates and opens that same draft on return',async()=>{
  mockDraft={id:'draft-id',name:'Chosen before login',template:'math-notes',created:Date.now()};saveWorkspaceIntent({kind:'create',title:mockDraft.name});history.replaceState(null,'','/?auth=complete');
  (createReportRepository as jest.Mock).mockResolvedValue(repo);const open=jest.fn();render(<CloudHome onOpenProject={open} onLogout={()=>{}}/>);
  await waitFor(()=>expect(open).toHaveBeenCalledTimes(1));expect(createReportRepository).toHaveBeenCalledWith('Chosen before login','draft-id');
  expect(openCloudProject).toHaveBeenCalledWith(repo.full_name,expect.any(Function),expect.any(Function),'draft-id',expect.any(Object));expect(mockDraft).toBeUndefined();
});
test('a failed upload is retried with the same files, never without them',async()=>{
  mockDraft={id:'draft-id',name:'My upload',files:[{path:'main.tex',content:'x'}],created:Date.now()};saveWorkspaceIntent({kind:'create',title:mockDraft.name});
  (createReportRepository as jest.Mock).mockResolvedValue(repo);(openCloudProject as jest.Mock).mockRejectedValueOnce(new Error('Network interrupted')).mockResolvedValue({id:'id'});
  render(<CloudHome onOpenProject={jest.fn()} onLogout={()=>{}}/>);fireEvent.click(await screen.findByText('Try again'));
  await waitFor(()=>expect(openCloudProject).toHaveBeenCalledTimes(2));expect((openCloudProject as jest.Mock).mock.calls[1].slice(2,4)).toEqual([expect.any(Function),'draft-id']);
});
test('a cancelled or failed report is not opened again by itself, and its files stay selected',async()=>{
  mockDraft={id:'draft-id',name:'My upload',files:[{path:'main.tex',content:'x'}],created:Date.now()};saveWorkspaceIntent({kind:'create',title:mockDraft.name});
  (createReportRepository as jest.Mock).mockResolvedValue(repo);(openCloudProject as jest.Mock).mockRejectedValue(new OpeningCancelled());
  const {unmount}=render(<CloudHome onOpenProject={jest.fn()} onLogout={()=>{}}/>);await screen.findAllByText(/^Opening cancelled/);
  expect(screen.queryByText('Could not prepare report')).toBeNull();unmount();
  render(<CloudHome onOpenProject={jest.fn()} onLogout={()=>{}}/>);await screen.findByRole('button',{name:'report'});await new Promise(done=>setTimeout(done,50));
  expect(openCloudProject).toHaveBeenCalledTimes(1);expect(createReportRepository).toHaveBeenCalledTimes(1);expect(mockDraft).toBeTruthy();
});
test('an empty repository asks what to put in it and fills that repository',async()=>{
  (openCloudProject as jest.Mock).mockRejectedValueOnce(new ReportSetupError('empty',{stage:'lock'},undefined,0,'empty')).mockResolvedValue({id:'id'});
  render(<CloudHome onOpenProject={jest.fn()} onLogout={()=>{}}/>);fireEvent.click(await screen.findByText('Open'));
  await screen.findByLabelText('New report');fireEvent.click(screen.getAllByText('Start editing')[0]);
  await waitFor(()=>expect(openCloudProject).toHaveBeenCalledTimes(2));expect((openCloudProject as jest.Mock).mock.calls[1][0]).toBe(repo.full_name);
  expect((openCloudProject as jest.Mock).mock.calls[1][2]).toEqual(expect.any(Function));expect(createReportRepository).not.toHaveBeenCalled();
});
test('recent reports lie on top, the list below can be searched and sorted',async()=>{
  const many=['alpha','beta','gamma','delta','epsilon'].map((name,index)=>({id:index+1,name,full_name:`student/${name}`,private:true,pushed_at:`2026-01-0${index+1}T00:00:00Z`}));
  localStorage.setItem('aztex-recent:1',JSON.stringify({'student/alpha':5}));(listReportRepositories as jest.Mock).mockResolvedValue({repositories:many,installationCount:1});
  render(<CloudHome onOpenProject={jest.fn()} onLogout={()=>{}}/>);
  const list=await screen.findByLabelText('Your reports'),names=()=>within(list).getAllByRole('listitem').map(item=>within(item).getAllByRole('button')[0].textContent);
  expect(names()).toEqual(['alpha','epsilon','delta','gamma','beta']);
  expect([...document.querySelectorAll('.az-report-cards h2')].map(node=>node.textContent)).toEqual(['alpha','epsilon','delta','gamma']);
  fireEvent.change(screen.getByLabelText('Sort reports'),{target:{value:'updated'}});expect(names()[0]).toBe('epsilon');
  fireEvent.change(screen.getByLabelText('Search reports'),{target:{value:'gam'}});expect(names()).toEqual(['gamma']);
});
test('a list that could not be loaded never looks like an empty account',async()=>{
  (listReportRepositories as jest.Mock).mockRejectedValue(new Error('No connection'));
  render(<CloudHome onOpenProject={jest.fn()} onLogout={()=>{}}/>);
  await screen.findByText(/Your reports could not be loaded/);expect(screen.queryByText('Start your first report')).toBeNull();
});
