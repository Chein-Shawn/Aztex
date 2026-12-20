import {github} from '../../src/components/lab/githubClient';
import {CloudError,cloudRuntime} from '../../src/components/lab/cloudRuntime';
import {createReportRepository,listReportRepositories,repositoryCapabilities} from '../../src/components/lab/repositoryService';
import {saveWorkspaceIntent,readWorkspaceIntent,clearWorkspaceIntent,consumeGithubReturn,safeRepository} from '../../src/components/lab/workspaceFlow';
jest.mock('../../src/components/lab/githubClient',()=>({github:jest.fn()}));
const api=github as jest.Mock;
beforeEach(()=>{api.mockReset();sessionStorage.clear();history.replaceState(null,'','/');});

test('creation always requests a private repository in the signed-in user account',async()=>{
  api.mockResolvedValue({id:1,full_name:'student/aztex-report',private:true});
  await createReportRepository('交流磁化率');
  expect(api).toHaveBeenCalledWith('/user/repos',expect.objectContaining({private:true,auto_init:false,description:'[Aztex] 交流磁化率'}));
  expect(api.mock.calls[0][1].name).toMatch(/^aztex-report-/);
});
test('rejects invalid report names before any GitHub request',async()=>{
  await expect(createReportRepository(' ')).rejects.toThrow(/1 and 100/);
  await expect(createReportRepository('x'.repeat(101))).rejects.toThrow(/1 and 100/);
  expect(api).not.toHaveBeenCalled();
});
test('refuses a non-private creation response and reports missing creation permission',async()=>{
  api.mockResolvedValueOnce({private:false});await expect(createReportRepository('report')).rejects.toThrow(/not uploaded/);
  api.mockRejectedValueOnce(new CloudError(403,'Denied'));await expect(createReportRepository('report')).rejects.toThrow(/creation permission/);
});
test('report picker includes only installed private writable active repositories, deduplicated',async()=>{
  const report={id:1,full_name:'student/report',private:true,permissions:{push:true}};
  api.mockImplementation(async(path:string)=>path.startsWith('/user/installations?')?{installations:[{id:2},{id:3}]}:{repositories:[report,{...report,id:2,private:false},{...report,id:3,permissions:{push:false}},{...report,id:4,archived:true}]});
  expect((await listReportRepositories()).repositories).toEqual([report]);
});
test('contents write alone does not advertise repository creation',async()=>{
  api.mockResolvedValueOnce({owner:{login:'owner'},permissions:{contents:'write'}});
  expect(await repositoryCapabilities('app')).toEqual({canCreate:false,owner:'owner'});
  api.mockResolvedValueOnce({permissions:{repository_creation:'write'}});expect((await repositoryCapabilities('app')).canCreate).toBe(true);
});
test('a repeated creation request recovers only the expected writable private repository',async()=>{
  cloudRuntime.user={id:'7',login:'student',appSlug:'app'};
  api.mockRejectedValueOnce(new CloudError(422,'Already exists')).mockResolvedValueOnce({id:1,full_name:'student/aztex-report-12345678',private:true,description:'[Aztex] report',permissions:{push:true}});
  expect((await createReportRepository('report','12345678-0000-4000-8000-000000000000')).private).toBe(true);
  expect(api).toHaveBeenLastCalledWith('/repos/student/aztex-report-12345678');
  api.mockRejectedValueOnce(new CloudError(422,'Already exists')).mockResolvedValueOnce({private:false,description:'[Aztex] report',permissions:{push:true}});
  await expect(createReportRepository('report','12345678-0000-4000-8000-000000000000')).rejects.toMatchObject({status:422});
});
test('authorization roundtrip retains the report draft but never treats URL parameters as permission',()=>{
  saveWorkspaceIntent({kind:'connect',repository:'student/report'});
  history.replaceState(null,'','/?installation_id=42&setup_action=update&other=keep');
  expect(consumeGithubReturn()).toBe(true);
  expect(location.search).toBe('?other=keep');
  expect(readWorkspaceIntent()?.repository).toBe('student/report');
  clearWorkspaceIntent();expect(readWorkspaceIntent()).toBeNull();
});
test('expired and malformed drafts cannot resume',()=>{
  for(const value of [{kind:'create',title:'bad'},{kind:'create',started:Date.now()-31*60000},{kind:'connect',repository:42,started:Date.now()}]){
    sessionStorage.setItem('aztex-workspace-intent',JSON.stringify(value));expect(readWorkspaceIntent()).toBeNull();
  }
});
test('project links stay restricted to a GitHub owner and repository',()=>{
  expect(safeRepository('https://github.com/student/report.git/')).toBe('student/report');
  expect(()=>safeRepository('https://evil.test/student/report')).toThrow();
  expect(()=>safeRepository('student/report/../other')).toThrow();
});
