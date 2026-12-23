import {webcrypto} from 'node:crypto';
import {TextDecoder,TextEncoder} from 'node:util';
Object.assign(globalThis,{TextDecoder,TextEncoder});Object.defineProperty(globalThis,'crypto',{value:webcrypto,configurable:true});
const store=new Map<string,any>();
jest.mock('../../src/services/FileStoreService',()=>({fileStoreService:{
  getFileByPath:async(path:string)=>store.get(path),batchStoreFiles:async(files:any[])=>{for(const file of files)store.set(file.path,file);}}}));
import {forgetLastPdf,readLastPdf,saveLastPdf,sourceFingerprint,stillCurrent} from '../../src/services/LastPdfService';
const file=(path:string,content:any)=>({id:path,name:path,path,type:'file',content}) as any;
const result={status:0,log:'',pdf:new Uint8Array([1,2,3]),artifacts:[{id:'synctex',name:'main.synctex.gz',data:new Uint8Array([7])}]};
beforeEach(()=>store.clear());
test('the last PDF comes back with its positions, until the source changes',async()=>{
  const source=[file('/main.tex','Hello'),file('/a.png',new Uint8Array([1]).buffer)],mark=await sourceFingerprint('/main.tex',source);
  await saveLastPdf('/main.tex',mark,result,'busytex-xetex',true);const last=await readLastPdf();
  expect([...last!.content]).toEqual([1,2,3]);expect([...last!.positions!]).toEqual([7]);
  expect(stillCurrent(last,mark,'busytex-xetex',true)).toBe(true);
  expect(stillCurrent(last,mark,'busytex-pdftex',false)).toBe(false);
  expect(stillCurrent({...last!,day:'yesterday'},mark,'busytex-xetex',true)).toBe(false);
  expect(await sourceFingerprint('/main.tex',[source[1],source[0]])).toBe(mark);
  expect(await sourceFingerprint('/main.tex',[file('/main.tex','Hello!'),source[1]])).not.toBe(mark);
  expect(await sourceFingerprint('/main.tex',[source[0],file('/a.png',new Uint8Array([2]).buffer)])).not.toBe(mark);
});
test('work files do not count as source',async()=>{
  const source=[file('/main.tex','Hello')];expect(await sourceFingerprint('/main.tex',[...source,file('/.texlyre_src/__output/main.log','x')])).toBe(await sourceFingerprint('/main.tex',source));
});
test('a PDF that does not match its record is not shown',async()=>{
  await saveLastPdf('/main.tex','mark',result,'busytex-xetex',true);store.get('/.texlyre_src/__output/main.pdf').content=new Uint8Array([1]).buffer;
  expect(await readLastPdf()).toBeNull();await forgetLastPdf();expect(await readLastPdf()).toBeNull();
});
