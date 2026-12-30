/** @jest-environment node */
import {webcrypto} from 'node:crypto';
import {serialize,deserialize} from 'node:v8';
import JSZip from 'jszip';
import {activeReportDraft,saveReportDraft,clearReportDraft,filesFromUpload,readUpload} from '../../src/components/lab/reportDraft';
beforeEach(()=>{Object.defineProperty(globalThis,'crypto',{value:webcrypto,configurable:true});global.structuredClone=value=>deserialize(serialize(value));const values=new Map();Object.defineProperty(globalThis,'localStorage',{value:{getItem:(key:string)=>values.get('local:'+key)||null,setItem:(key:string,value:string)=>values.set('local:'+key,value),removeItem:(key:string)=>values.delete('local:'+key)},configurable:true});Object.defineProperty(globalThis,'sessionStorage',{value:{getItem:(key:string)=>values.get(key)||null,setItem:(key:string,value:string)=>values.set(key,value),removeItem:(key:string)=>values.delete(key)},configurable:true});});
test('private uploads survive sign-in navigation in local IndexedDB without a network upload',async()=>{
  const network=global.fetch=jest.fn();const files=await filesFromUpload([new File(['\\documentclass{article}'],'main.tex'),new File([new Uint8Array([0,255,2])],'figure.png')]);
  const draft=await saveReportDraft({name:'Private upload',files});
  const recovered=await activeReportDraft();expect(recovered?.id).toBe(draft.id);expect(recovered?.files?.[0].content).toBe('\\documentclass{article}');
  expect([...new Uint8Array(recovered!.files![1].content as ArrayBuffer)]).toEqual([0,255,2]);expect(network).not.toHaveBeenCalled();
  await clearReportDraft();expect(await activeReportDraft()).toBeUndefined();
});
test('ZIP imports strip one enclosing folder and ignore generated compiler files',async()=>{
  const zip=new JSZip();zip.file('project/main.tex','\\documentclass{article}');zip.file('project/main.log','generated log');zip.file('project/data.csv','x,y\n1,2');
  const files=await filesFromUpload([new File([await zip.generateAsync({type:'uint8array'})],'report.zip')]);expect(files.map(f=>f.path)).toEqual(['main.tex','data.csv']);
});
test('duplicate names, escaping paths and uploads without LaTeX cannot start a report',async()=>{
  await expect(filesFromUpload([new File(['a'],'main.tex'),new File(['b'],'main.tex')])).rejects.toThrow(/unique/);
  await expect(filesFromUpload([new File(['notes'],'notes.txt')])).rejects.toThrow(/LaTeX source/);
  const zip=new JSZip();zip.file('../main.tex','\\documentclass{article}');await expect(filesFromUpload([new File([await zip.generateAsync({type:'uint8array'})],'report.zip')])).rejects.toThrow(/unsafe/);
});

test('drafts survive a new browser session and do not expire after 24 hours',async()=>{
  const first=await saveReportDraft({name:'First',files:[{path:'main.tex',content:'edited content'}]});
  const now=Date.now;Date.now=()=>first.created+3*86400000;sessionStorage.removeItem('aztex-active-draft');
  try{expect((await activeReportDraft())?.files?.[0].content).toBe('edited content');}finally{Date.now=now;}
  const second=await saveReportDraft({name:'Second',template:'article'});
  const {openDB}=await import('idb');const db=await openDB('aztex-report-drafts',1);
  try{expect((await db.get('drafts',first.id)).name).toBe('First');expect((await db.get('drafts',second.id)).name).toBe('Second');}finally{db.close();}
});
// The archive "Export account" writes, built from the same layout the exporter uses.
async function workspaceZip(projects:{id:string;name:string;files:Record<string,string|Uint8Array>;live?:Record<string,string>}[]){
  const zip=new JSZip();zip.file('manifest.json',JSON.stringify({version:'1.0.0',lastSync:1,mode:'export'}));zip.file('account.json','{}');
  zip.file('projects.json',JSON.stringify(projects.map(({id,name})=>({id,name,mainFile:'/main.tex'}))));
  for(const project of projects){
    const root=`projects/${project.id}/`,records=Object.keys(project.files).map((path,index)=>({id:`f${index}`,path:`/${path}`,type:'file',documentId:project.live?.[path]===undefined?undefined:`doc-${index}`}));
    zip.file(`${root}metadata.json`,JSON.stringify({id:project.id}));zip.file(`${root}files/.texlyre_metadata.json`,JSON.stringify([{id:'d',path:'/figures',type:'directory'},...records]));
    zip.file(`${root}documents/.texlyre_metadata.json`,JSON.stringify(records.filter(r=>r.documentId).map(r=>({id:r.documentId,name:r.path}))));
    for(const [path,content]of Object.entries(project.files))zip.file(`${root}files/${path}`,content);
    for(const record of records)if(record.documentId){zip.file(`${root}documents/${record.documentId}.yjs`,new Uint8Array([1,2]));zip.file(`${root}documents/${record.documentId}.txt`,project.live![record.path.slice(1)]);}
  }
  return new File([await zip.generateAsync({type:'uint8array'}) as BlobPart],'texlyre-projects.zip');
}
test('an Aztex export opens as the report it holds, with the newest text and its pictures',async()=>{
  const file=await workspaceZip([{id:'00000000-0000-4000-8000-00000000002a',name:'微波實驗',files:{'main.tex':'\\documentclass{article} old','sample.bib':'@book{a}','figures/plot.png':new Uint8Array([137,80])},live:{'main.tex':'\\documentclass{article} newest'}}]);
  const {files,name}=await readUpload([file]);expect(name).toBe('微波實驗');
  expect(files.map(f=>f.path).sort()).toEqual(['figures/plot.png','main.tex','sample.bib']);
  expect(files.find(f=>f.path==='main.tex')!.content).toBe('\\documentclass{article} newest');expect([...new Uint8Array(files.find(f=>f.path==='figures/plot.png')!.content as ArrayBuffer)]).toEqual([137,80]);
});
test('an export with several reports asks which one to open',async()=>{
  const file=await workspaceZip([{id:'one',name:'First',files:{'main.tex':'\\documentclass{article} 1'}},{id:'two',name:'Second',files:{'main.tex':'\\documentclass{article} 2'}}]);
  await expect(readUpload([file])).rejects.toMatchObject({names:['First','Second']});
  expect((await readUpload([file],1)).files[0].content).toContain('2');
});
test('files that computers add are left out, while escaping paths are still refused',async()=>{
  const zip=new JSZip();for(const [path,text]of [['r/main.tex','\\documentclass{article}'],['r/.DS_Store','x'],['r/.git/config','x'],['r/.gitignore','x'],['__MACOSX/r/._main.tex','x']])zip.file(path,text);
  expect((await readUpload([new File([await zip.generateAsync({type:'uint8array'}) as BlobPart],'r.zip')])).files.map(f=>f.path)).toEqual(['main.tex']);
  const bad=new JSZip();bad.file('main.tex','\\documentclass{article}');bad.file('.git/../../escape.tex','x');
  await expect(readUpload([new File([await bad.generateAsync({type:'uint8array'}) as BlobPart],'r.zip')])).rejects.toThrow(/unsafe/);
});
test('workspace metadata expansion is bounded before reading the project list',async()=>{
  const zip=new JSZip();zip.file('manifest.json','{}');zip.file('projects.json',' '.repeat(1024*1024+1)+'[]');
  const bytes=await zip.generateAsync({type:'uint8array',compression:'DEFLATE'});
  await expect(readUpload([new File([bytes as BlobPart],'workspace.zip')])).rejects.toThrow(/size limit/);
});
