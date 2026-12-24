import * as Y from 'yjs';
import {latexService} from '../../src/services/LaTeXService';
import {busyTexService} from '../../src/extensions/texlyre-busytex/BusyTeXService';
import {fileStoreService} from '../../src/services/FileStoreService';
const mockLive=new Y.Doc();let mockEngine='busytex-pdftex',mockProject=0;
jest.mock('@/i18n',()=>({t:(key:string)=>key}));
jest.mock('../../src/services/FileStoreService',()=>({fileStoreService:{getCurrentProjectId:()=>`project-${mockProject}`,getFile:jest.fn(),getAllFiles:jest.fn().mockResolvedValue([])}}));
jest.mock('../../src/services/CollabService',()=>({collabService:{getDocContainer:()=>({doc:mockLive})}}));
jest.mock('../../src/extensions/texlyre-busytex/BusyTeXService',()=>({busyTexService:{isReady:()=>true,getCurrentEngineType:()=>mockEngine,initialize:async(engine:string)=>{mockEngine=engine;},compile:jest.fn(),addStatusListener:()=>()=>{},getStatus:()=> 'ready'}}));
jest.mock('../../src/extensions/swiftlatex/SwiftLaTeXService',()=>({swiftLaTeXService:{addStatusListener:()=>()=>{},getStatus:()=> 'ready'}}));
jest.mock('../../src/services/NotificationService',()=>({notificationService:{showLoading:jest.fn(),showSuccess:jest.fn(),showError:jest.fn(),showInfo:jest.fn()},shouldShowNotification:()=>false}));
const node={id:'file',type:'file' as const,name:'main.tex',path:'/main.tex',lastModified:1,documentId:'text-id',content:'stale tree content'};
beforeEach(async()=>{jest.clearAllMocks();mockProject++;mockEngine='busytex-pdftex';await latexService.setEngine('busytex-pdftex');mockLive.getText('codemirror').delete(0,mockLive.getText('codemirror').length);mockLive.getText('codemirror').insert(0,'latest collaborative text');(fileStoreService.getFile as jest.Mock).mockResolvedValue({...node,content:'stale stored content'});});
test('compiles live shared text immediately, falls back after engine failure and remembers success',async()=>{
  const compile=busyTexService.compile as jest.Mock;compile.mockResolvedValueOnce({status:1,log:'Engine crashed'}).mockResolvedValue({status:0,pdf:new Uint8Array([37,80,68,70]),log:'PDF'});
  const result=await latexService.compileLaTeX('/main.tex',[node],'pdf',true);
  expect(result.engine).toBe('busytex-xetex');expect(compile.mock.calls[0][1][0].content).toBe('latest collaborative text');
  compile.mockClear();await latexService.compileLaTeX('/main.tex',[node],'pdf',true);expect(compile).toHaveBeenCalledTimes(1);expect(latexService.getCurrentEngineType()).toBe('busytex-xetex');
});
test('a fixed compiler failure never falls back',async()=>{
  (busyTexService.compile as jest.Mock).mockResolvedValue({status:1,log:'driver failed'});
  const result=await latexService.compileLaTeX('/main.tex',[node],'pdf',false);
  expect(busyTexService.compile).toHaveBeenCalledTimes(1);expect(result.engine).toBe('busytex-pdftex');
});
test('newly uploaded files are compiled before a delayed UI file tree refresh',async()=>{
  const asset={id:'plot',type:'file',name:'plot.png',path:'/plot.png',content:new Uint8Array([1,2,3]).buffer};
  (fileStoreService.getAllFiles as jest.Mock).mockResolvedValueOnce([node,asset]);
  (busyTexService.compile as jest.Mock).mockResolvedValue({status:0,pdf:new Uint8Array([37,80,68,70]),log:'PDF'});
  await latexService.compileLaTeX('/main.tex',[node],'pdf',true);
  expect((busyTexService.compile as jest.Mock).mock.calls[0][1].map((f:any)=>f.path)).toContain('/plot.png');
});
test('package files kept from an earlier compile never choose the engine',async()=>{
  const kept={id:'kept',type:'file',name:'26_pgfplots.sty',path:'/.texlyre_cache/__btex/remote/26_pgfplots.sty',content:'\\directlua{x}\\usepackage{xeCJK}'};
  (fileStoreService.getAllFiles as jest.Mock).mockResolvedValueOnce([node,kept]);
  (busyTexService.compile as jest.Mock).mockResolvedValue({status:0,pdf:new Uint8Array([37,80,68,70]),log:'PDF'});
  const result=await latexService.compileLaTeX('/main.tex',[node],'pdf',true);
  expect(result.engine).toBe('busytex-pdftex');
  expect((busyTexService.compile as jest.Mock).mock.calls[0][1].map((f:any)=>f.path)).toContain(kept.path);
});
