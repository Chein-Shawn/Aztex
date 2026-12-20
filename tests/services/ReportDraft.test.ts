/** @jest-environment node */
import {webcrypto} from 'node:crypto';
import {serialize,deserialize} from 'node:v8';
import JSZip from 'jszip';
import {activeReportDraft,saveReportDraft,clearReportDraft,filesFromUpload} from '../../src/components/lab/reportDraft';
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
