import * as Y from 'yjs';
import {IndexeddbPersistence} from 'y-indexeddb';
import {authService} from '../../services/AuthService';
import {fileStoreService} from '../../services/FileStoreService';
import {collabService} from '../../services/CollabService';
import {chooseMainTexFile} from '../../services/AutomaticLaTeXCompiler';
import type {FileNode} from '../../types/files';
import {seedDraft,saveReportDraft,type ReportDraft} from './reportDraft';
import {rememberWorkspace} from './localWorkspaceIndex';
import {isStateName} from './gitProtocol';
import {waitForLocalStorage,type ReportProgressListener} from './reportProgress';
import {ensureTemplateAssets,templateKey} from './templateAssets';
export interface WorkspaceSnapshot {files:FileNode[];states:Record<string,Uint8Array>;}
async function persistedDoc<T>(id:string,name:string,run:(doc:Y.Doc)=>T|Promise<T>):Promise<T>{
  const live=collabService.getDocContainer(id,name)?.doc;
  if(live)return run(live);
  const doc=new Y.Doc(),db=new IndexeddbPersistence(`texlyre-project-${id}-${name}`,doc);
  try{await waitForLocalStorage(db.whenSynced);return await run(doc);}finally{await db.destroy();doc.destroy();}
}
export async function createLocalWorkspace(draft:ReportDraft,onProgress?:ReportProgressListener){
  if(!authService.getCurrentUser())await authService.cacheLocalIdentity();
  const project=await authService.createProject({name:draft.name,description:'Local draft',type:'latex',tags:[],isFavorite:false});
  const id=project.id;
  rememberWorkspace({id,name:draft.name,created:Date.now()});
  if(draft.template){
    const response=await fetch(`${__BASE_PATH__}/templates/entries/${draft.template}.tex`);
    if(!response.ok)throw new Error('Could not load template source. Please retry.');
    const source=await response.text();
    localStorage.setItem(templateKey(id),draft.template);
    await seedDraft({...draft,template:undefined,files:[{path:'main.tex',content:source}]},id,onProgress);
  }else await seedDraft(draft,id,onProgress);
  await fileStoreService.initialize(`yjs:${id}`);
  const files=await fileStoreService.getAllFiles(false,false,true);
  const root=chooseMainTexFile(files.filter(f=>f.type==='file'&&typeof f.content==='string').map(f=>({path:f.path,content:f.content as string})));
  const main=files.find(f=>f.path===root);if(!main)throw new Error('The upload needs a LaTeX source file (.tex).');
  await persistedDoc(id,'yjs_metadata',async metadata=>{
    const data=metadata.getMap<any>('data');
    if(!(data.get('documents')||[]).length){
      const documentId=crypto.randomUUID(),source=String(main.content||'');
      await persistedDoc(id,`yjs_${documentId}`,doc=>{doc.getText('codemirror').insert(0,source);});
      await fileStoreService.storeFile({...main,documentId},{showConflictDialog:false});
      data.set('documents',[{id:documentId,name:main.path,content:source,createdAt:Date.now()}]);data.set('currentDocId',documentId);
    }
    data.set('projectMetadata',{...data.get('projectMetadata'),name:draft.name,type:'latex',mainFile:main.path,latexEngineMode:'auto',latexAutoCompileOnSave:true});
  });
  return id;
}
export async function snapshotWorkspace(id:string):Promise<WorkspaceSnapshot>{
  await fileStoreService.initialize(`yjs:${id}`);
  const files=(await fileStoreService.getAllFiles(false,false,true)).map(file=>({...file})),states:Record<string,Uint8Array>={};
  const names=new Set(['yjs_metadata',...files.filter(f=>f.documentId).map(f=>`yjs_${f.documentId}`)]);
  await persistedDoc(id,'yjs_metadata',doc=>{for(const d of (doc.getMap<any>('data').get('documents')||[]))if(d.id)names.add(`yjs_${d.id}`);});
  for(const name of names)await persistedDoc(id,name,doc=>{states[name]=Y.encodeStateAsUpdate(doc);});
  // Resolve linked text from the latest live Y.Doc, not the initial upload.
  for(const file of files)if(file.documentId)await persistedDoc(id,`yjs_${file.documentId}`,doc=>{file.content=doc.getText('codemirror').toString();});
  return {files,states};
}
export async function restoreWorkspaceSnapshot(id:string,snapshot:WorkspaceSnapshot,onProgress?:ReportProgressListener){
  await fileStoreService.initialize(`yjs:${id}`);
  for(const [name,bytes]of Object.entries(snapshot.states)){
    if(!isStateName(name))throw new Error('Invalid local recovery document.');
    await persistedDoc(id,name,doc=>{Y.applyUpdate(doc,bytes);});
  }
  let completed=0;
  for(const file of snapshot.files){onProgress?.({stage:'local',file:file.path,completed,total:snapshot.files.length});await fileStoreService.storeFile(file,{showConflictDialog:false});completed++;}
}
export async function prepareWorkspaceBackup(id:string){
  await ensureTemplateAssets(id);
  const snapshot=await snapshotWorkspace(id);
  const name=await persistedDoc(id,'yjs_metadata',doc=>doc.getMap<any>('data').get('projectMetadata')?.name||'Report');
  return saveReportDraft({name,workspaceId:id,snapshot});
}
export async function readWorkspaceText(id:string,path:string){
  if(fileStoreService.getCurrentProjectId()!==id)throw new Error('Open this report before using AI.');
  const file=await fileStoreService.getFileByPath(`/${path.replace(/^\//,'')}`);
  if(!file||file.isBinary||file.type!=='file')throw new Error('Report text file not found.');
  return file.documentId?persistedDoc(id,`yjs_${file.documentId}`,doc=>doc.getText('codemirror').toString()):String(file.content||'');
}
export async function applyWorkspaceEdits(id:string,edits:{path:string;base:string;content:string}[]){
  if(!edits.length||edits.length>20||new Set(edits.map(e=>e.path)).size!==edits.length)throw new Error('Invalid edit selection.');
  const prepared=[];
  for(const edit of edits){
    if(!/^\/?(?!.*(?:^|\/)\.)[^\x00-\x1f\\]+\.(tex|ltx|latex|bib|sty|cls|bst|txt|csv|md)$/i.test(edit.path)||typeof edit.content!=='string')throw new Error('Only report source files can be edited.');
    const file=await fileStoreService.getFileByPath(`/${edit.path.replace(/^\//,'')}`);
    if(!file||await readWorkspaceText(id,edit.path)!==edit.base)throw new Error('The report changed during review. Compare the latest version.');
    prepared.push({file,edit});
  }
  const handles:{file:FileNode;edit:typeof edits[number];doc:Y.Doc}[]=[],cleanup:(()=>Promise<void>)[]=[];
  try{
    for(const {file,edit}of prepared)if(file.documentId){
      const name=`yjs_${file.documentId}`,live=collabService.getDocContainer(id,name)?.doc;
      if(live)handles.push({file,edit,doc:live});
      else {const doc=new Y.Doc(),db=new IndexeddbPersistence(`texlyre-project-${id}-${name}`,doc);cleanup.push(async()=>{await db.destroy();doc.destroy();});await waitForLocalStorage(db.whenSynced);handles.push({file,edit,doc});}
    }
    if(fileStoreService.getCurrentProjectId()!==id)throw new Error('The workspace changed. Return to the original report and retry.');
    if(handles.some(({doc,edit})=>doc.getText('codemirror').toString()!==edit.base))throw new Error('The report changed during review. Compare the latest version.');
    const plain=prepared.filter(({file})=>!file.documentId);
    if(plain.length)await fileStoreService.replaceUnlinkedTexts(id,plain.map(({file,edit})=>({id:file.id,path:file.path,base:edit.base,content:edit.content})));
    // The CRDT documents are independent of the disk transaction. Re-check after it.
    if(handles.some(({doc,edit})=>doc.getText('codemirror').toString()!==edit.base))throw new Error(plain.length?'Local text files were saved, but a collaborative file changed. Compare it again before applying the remaining edits.':'The report changed during review. Compare the latest version.');
    for(const {doc,edit}of handles){const text=doc.getText('codemirror');doc.transact(()=>{text.delete(0,text.length);text.insert(0,edit.content);},'reviewed-ai');}
    document.dispatchEvent(new CustomEvent('aztex-source-changed',{detail:{projectId:id}}));
  }finally{await Promise.all(cleanup.map(close=>close()));}
}
