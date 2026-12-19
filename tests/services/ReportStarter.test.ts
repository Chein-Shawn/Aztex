/** @jest-environment node */
import * as Y from 'yjs';
import {IndexeddbPersistence} from 'y-indexeddb';
import JSZip from 'jszip';
import {webcrypto} from 'node:crypto';
import {serialize,deserialize} from 'node:v8';
import {seedReport} from '../../src/components/lab/reportStarter';
import {fileStoreService} from '../../src/services/FileStoreService';
const mockFiles=new Map<string,any>();
jest.mock('../../src/services/FileStoreService',()=>({fileStoreService:{initialize:jest.fn(),getFileByPath:async(p:string)=>mockFiles.get(p),storeFile:jest.fn(async(f:any)=>{mockFiles.set(f.path,f);})}}));
beforeEach(()=>{Object.defineProperty(globalThis,'crypto',{value:webcrypto,configurable:true});global.structuredClone=value=>deserialize(serialize(value));mockFiles.clear();jest.clearAllMocks();});
test('interrupted template extraction resumes without duplicate source text or missing metadata',async()=>{
  const zip=new JSZip(),source='\\documentclass{article}\\begin{document}Test\\end{document}';
  zip.file('main.tex',source);zip.file('assets/data.txt','measurements');zip.file('manifest.json',JSON.stringify({files:['main.tex','assets/data.txt']}));
  const archive=await zip.generateAsync({type:'uint8array'});
  global.fetch=jest.fn().mockResolvedValue({ok:true,headers:new Map(),body:null,arrayBuffer:async()=>archive.buffer});
  const store=fileStoreService.storeFile as jest.Mock;let interrupted=false;
  store.mockImplementation(async(f:any)=>{if(f.path==='/assets/data.txt'&&!interrupted){interrupted=true;throw new Error('Disk temporarily unavailable');}mockFiles.set(f.path,f);});
  const id=crypto.randomUUID(),progress=jest.fn();
  await expect(seedReport(`yjs:${id}`,progress)).rejects.toThrow('Disk temporarily unavailable');
  await seedReport(`yjs:${id}`,progress);
  const metadata=new Y.Doc(),persistence=new IndexeddbPersistence(`texlyre-project-${id}-yjs_metadata`,metadata);
  await persistence.whenSynced;const documents=metadata.getMap('data').get('documents') as {id:string}[];
  expect(documents).toHaveLength(1);expect(mockFiles.has('/assets/data.txt')).toBe(true);
  const text=new Y.Doc(),db=new IndexeddbPersistence(`texlyre-project-${id}-yjs_${documents[0].id}`,text);await db.whenSynced;
  expect(text.getText('codemirror').toString()).toBe(source);
  expect(progress.mock.calls.some(([p])=>p.stage==='template')).toBe(true);expect(progress.mock.calls.some(([p])=>p.stage==='local'&&p.completed===2)).toBe(true);
  await db.destroy();text.destroy();await persistence.destroy();metadata.destroy();
});
