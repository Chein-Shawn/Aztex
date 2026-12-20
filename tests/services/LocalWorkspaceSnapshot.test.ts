/** @jest-environment node */
import * as Y from 'yjs';
import {IndexeddbPersistence} from 'y-indexeddb';
import {webcrypto} from 'node:crypto';
import {serialize,deserialize} from 'node:v8';
import {snapshotWorkspace,restoreWorkspaceSnapshot,applyWorkspaceEdits} from '../../src/components/lab/localWorkspace';
const mockFiles=new Map<string,any>(),mockLive=new Map<string,Y.Doc>();let mockProject='';
jest.mock('../../src/services/FileStoreService',()=>({fileStoreService:{initialize:async(url:string)=>{mockProject=url.slice(4);},getCurrentProjectId:()=>mockProject,getAllFiles:async()=>[...mockFiles.values()],getFileByPath:async(path:string)=>mockFiles.get(path),storeFile:async(file:any)=>mockFiles.set(file.path,{...file})}}));
jest.mock('../../src/services/AuthService',()=>({authService:{}}));
jest.mock('../../src/services/CollabService',()=>({collabService:{getDocContainer:(_id:string,name:string)=>mockLive.has(name)?{doc:mockLive.get(name)}:undefined}}));
jest.mock('../../src/components/lab/templateAssets',()=>({ensureTemplateAssets:async()=>{},templateKey:(id:string)=>id}));
beforeEach(()=>{Object.defineProperty(globalThis,'crypto',{value:webcrypto,configurable:true});global.structuredClone=value=>deserialize(serialize(value));mockFiles.clear();mockLive.clear();mockProject='';});
test('snapshot uses newest live Yjs text and preserves document IDs and binary attachments on restore',async()=>{
  const id=crypto.randomUUID(),docId=crypto.randomUUID(),doc=new Y.Doc(),meta=new Y.Doc();
  doc.getText('codemirror').insert(0,'latest collaborative edit');meta.getMap('data').set('documents',[{id:docId,name:'/main.tex'}]);
  mockLive.set('yjs_'+docId,doc);mockLive.set('yjs_metadata',meta);
  mockFiles.set('/main.tex',{id:'source',path:'/main.tex',name:'main.tex',type:'file',content:'old upload',documentId:docId});mockFiles.set('/figure.png',{id:'image',path:'/figure.png',name:'figure.png',type:'file',isBinary:true,content:new Uint8Array([0,255,2]).buffer});
  const snapshot=await snapshotWorkspace(id);expect(snapshot.files[0].content).toBe('latest collaborative edit');expect(mockFiles.get('/main.tex').content).toBe('old upload');
  mockLive.clear();mockFiles.clear();const target=crypto.randomUUID();await restoreWorkspaceSnapshot(target,snapshot);
  expect(mockFiles.get('/main.tex').documentId).toBe(docId);expect([...new Uint8Array(mockFiles.get('/figure.png').content)]).toEqual([0,255,2]);
  const recovered=new Y.Doc(),db=new IndexeddbPersistence(`texlyre-project-${target}-yjs_${docId}`,recovered);await db.whenSynced;expect(recovered.getText('codemirror').toString()).toBe('latest collaborative edit');await db.destroy();recovered.destroy();doc.destroy();meta.destroy();
});
test('stale AI proposals fail before any selected text is changed',async()=>{
  mockProject='project';mockFiles.set('/main.tex',{path:'/main.tex',type:'file',content:'current'});mockFiles.set('/notes.tex',{path:'/notes.tex',type:'file',content:'new notes'});
  await expect(applyWorkspaceEdits('project',[{path:'main.tex',base:'current',content:'change'},{path:'notes.tex',base:'stale notes',content:'change'}])).rejects.toThrow(/changed/);
  expect(mockFiles.get('/main.tex').content).toBe('current');
});
