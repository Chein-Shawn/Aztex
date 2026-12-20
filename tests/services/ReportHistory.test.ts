import {github} from '../../src/components/lab/githubClient';
import {createReportRepository} from '../../src/components/lab/repositoryService';
import {reportVersions,copyReportVersion} from '../../src/components/lab/versionService';
import {CloudError} from '../../src/components/lab/cloudRuntime';
jest.mock('../../src/components/lab/githubClient',()=>({...jest.requireActual('../../src/components/lab/githubClient'),github:jest.fn()}));
jest.mock('../../src/components/lab/repositoryService',()=>({createReportRepository:jest.fn()}));
beforeEach(()=>jest.clearAllMocks());
test('history presents GitHub authors and timestamps',async()=>{
  (github as jest.Mock).mockResolvedValue([{sha:'a'.repeat(40),html_url:'https://github.com/student/report/commit/a',author:{login:'classmate'},commit:{message:'Updated results',author:{date:'2026-12-20T00:00:00Z'}}}]);
  expect(await reportVersions('student/report')).toEqual([expect.objectContaining({author:'classmate',message:'Updated results',date:'2026-12-20T00:00:00Z'})]);
});
test('a version copy writes source and binary assets to a new private report with a non-forced commit',async()=>{
  (createReportRepository as jest.Mock).mockResolvedValue({full_name:'student/copy',private:true});
  (github as jest.Mock).mockImplementation(async(path:string,body?:any,method?:string)=>{
    if(path.includes('/git/ref/heads/'))throw new CloudError(409,'Empty repository');
    if(path.includes('/contents/')&&body===undefined)throw new CloudError(404,'Not found');
    if(path.includes('/contents/'))return {commit:{sha:'initial'}};
    if(path.endsWith('/git/commits/initial'))return {tree:{sha:'initial-tree'}};
    if(path.includes('/git/trees/initial?'))return {tree:[{path:'.vocaldive/README.md',type:'blob',sha:'readme'}]};
    if(path.endsWith('/git/blobs'))return {sha:'blob'};
    if(path.endsWith('/git/trees'))return {sha:'tree'};
    if(path.endsWith('/git/commits'))return {sha:'copied'};
    if(path==='/repos/student/copy')return {default_branch:'main'};
    if(method==='PATCH')return {};
    throw new Error(`Unexpected ${path}`);
  });
  const progress=jest.fn();await copyReportVersion('Version copy','stable-copy-id',[{path:'main.tex',content:new TextEncoder().encode('report')},{path:'plot.png',content:new Uint8Array([0,255])}],progress);
  expect(createReportRepository).toHaveBeenCalledWith('Version copy','stable-copy-id');expect(progress).toHaveBeenLastCalledWith(2,2);
  expect(github).toHaveBeenCalledWith('/repos/student/copy/git/refs/heads/main',{sha:'copied',force:false},'PATCH');
});
test('retrying a copy never replaces files edited in the destination',async()=>{
  (createReportRepository as jest.Mock).mockResolvedValue({full_name:'student/copy',private:true});
  (github as jest.Mock).mockImplementation(async(path:string)=>{
    if(path==='/repos/student/copy')return {default_branch:'main'};
    if(path.includes('/git/ref/heads/'))return {object:{sha:'existing'}};
    if(path.endsWith('/git/blobs'))return {sha:'requested'};
    if(path.includes('/git/trees/existing'))return {tree:[{path:'main.tex',type:'blob',sha:'edited'}]};
    throw new Error(`Unexpected mutation ${path}`);
  });
  await expect(copyReportVersion('copy','stable',[{path:'main.tex',content:new TextEncoder().encode('source')}])).rejects.toThrow(/changed/);
  expect((github as jest.Mock).mock.calls.some(call=>call[2]==='PATCH'||call[2]==='PUT')).toBe(false);
});
