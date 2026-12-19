import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import CloudHome from '../../src/components/lab/CloudHome';
import {cloudRuntime} from '../../src/components/lab/cloudRuntime';
import {openCloudProject} from '../../src/components/lab/cloudProjects';
import {listReportRepositories,repositoryCapabilities,createReportRepository} from '../../src/components/lab/repositoryService';
import {saveWorkspaceIntent,readWorkspaceIntent} from '../../src/components/lab/workspaceFlow';
jest.mock('react-i18next',()=>({useTranslation:()=>({t:(key:string)=>key})}));
jest.mock('../../src/components/lab/cloudProjects',()=>({openCloudProject:jest.fn()}));
jest.mock('../../src/components/lab/repositoryService',()=>({...jest.requireActual('../../src/components/lab/repositoryService'),listReportRepositories:jest.fn(),repositoryCapabilities:jest.fn(),listSelectableRepositories:jest.fn().mockResolvedValue([]),createReportRepository:jest.fn()}));
jest.mock('../../src/components/lab/WorkspaceChrome',()=>({__esModule:true,default:({children}:any)=><div>{children}</div>,WorkspaceIcon:()=>null}));
jest.mock('../../src/components/common/Modal',()=>({__esModule:true,default:({isOpen,title,children}:any)=>isOpen?<section aria-label={title}>{children}</section>:null}));
const repo={id:1,name:'report',full_name:'student/report',private:true};
beforeEach(()=>{
  jest.clearAllMocks();sessionStorage.clear();localStorage.clear();history.replaceState(null,'','/');
  cloudRuntime.user={id:'1',login:'student',appSlug:'app'};
  (listReportRepositories as jest.Mock).mockResolvedValue({repositories:[repo],installationCount:1});
  (repositoryCapabilities as jest.Mock).mockResolvedValue({canCreate:true,owner:'owner'});
  (openCloudProject as jest.Mock).mockResolvedValue({id:'project-id'});
});
test('verified authorization return automatically opens the chosen report once',async()=>{
  saveWorkspaceIntent({kind:'connect',repository:repo.full_name});history.replaceState(null,'','/?installation_id=1');const open=jest.fn();
  render(<CloudHome onOpenProject={open} onLogout={()=>{}}/>);
  await waitFor(()=>expect(open).toHaveBeenCalledTimes(1));expect(openCloudProject).toHaveBeenCalledWith(repo.full_name,expect.any(Function));expect(readWorkspaceIntent()).toBeNull();
});
test('return parameters cannot open an unauthorized report',async()=>{
  saveWorkspaceIntent({kind:'connect',repository:'other/private'});history.replaceState(null,'','/?installation_id=1');
  render(<CloudHome onOpenProject={jest.fn()} onLogout={()=>{}}/>);
  await screen.findByLabelText('GitHub projects');expect(openCloudProject).not.toHaveBeenCalled();
});
test('failed initial opening retries the already created repository without creating a duplicate',async()=>{
  (createReportRepository as jest.Mock).mockResolvedValue(repo);(openCloudProject as jest.Mock).mockRejectedValueOnce(new Error('Network interrupted')).mockResolvedValue({id:'id'});
  render(<CloudHome onOpenProject={jest.fn()} onLogout={()=>{}}/>);await screen.findByText('report');
  fireEvent.click(screen.getByText('New report'));fireEvent.change(screen.getByPlaceholderText('For example: Physics lab report'),{target:{value:'Physics'}});
  fireEvent.click(screen.getByText('Create private report'));await screen.findByRole('alert');
  fireEvent.click(screen.getByText('Open created report'));await waitFor(()=>expect(openCloudProject).toHaveBeenCalledTimes(2));
  expect(createReportRepository).toHaveBeenCalledTimes(1);
});
test('missing app permission leaves existing projects usable and disables creation honestly',async()=>{
  (repositoryCapabilities as jest.Mock).mockResolvedValue({canCreate:false,owner:'owner'});
  render(<CloudHome onOpenProject={jest.fn()} onLogout={()=>{}}/>);await screen.findByText('report');fireEvent.click(screen.getByText('New report'));
  fireEvent.change(screen.getByPlaceholderText('For example: Physics lab report'),{target:{value:'Physics'}});
  expect(screen.getByText('Create private report')).toBeDisabled();expect(screen.getByText('Use an existing project')).toBeEnabled();
});
