import {openDB} from 'idb';
import {FileStoreService} from '../../src/services/FileStoreService';
jest.mock('../../src/services/QuotaService',()=>({isQuotaExceededError:()=>false,quotaService:{ensureSpace:async()=>{},markStale:()=>{}}}));
jest.mock('../../src/services/FileHandlerService',()=>({fileHandlerService:{mirrorFiles:async()=>{}}}));
let store:FileStoreService,db:any;
beforeEach(async()=>{db=await openDB('reviewed-file-test-'+Math.random(),1,{upgrade(db){db.createObjectStore('files',{keyPath:'id'});}});store=new FileStoreService();(store as any).db=db;(store as any).projectId='project';for(const id of ['a','b'])await db.put('files',{id,path:'/'+id+'.tex',name:id+'.tex',type:'file',content:'base '+id});});
afterEach(()=>db.close());
test('a stale second base aborts the entire disk transaction',async()=>{await expect(store.replaceUnlinkedTexts('project',[{id:'a',path:'/a.tex',base:'base a',content:'new a'},{id:'b',path:'/b.tex',base:'stale',content:'new b'}])).rejects.toThrow(/changed/);expect((await db.get('files','a')).content).toBe('base a');});
test('fresh reviewed files commit together and another project is rejected',async()=>{await store.replaceUnlinkedTexts('project',[{id:'a',path:'/a.tex',base:'base a',content:'new a'},{id:'b',path:'/b.tex',base:'base b',content:'new b'}]);expect((await db.get('files','a')).content).toBe('new a');expect((await db.get('files','b')).content).toBe('new b');await expect(store.replaceUnlinkedTexts('other',[{id:'a',path:'/a.tex',base:'new a',content:'bad'}])).rejects.toThrow(/workspace/);});
