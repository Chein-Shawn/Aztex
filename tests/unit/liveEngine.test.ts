import {readFileSync} from 'node:fs';
import vm from 'node:vm';
// The real engine is tested by tests/live-engine/*.mjs, which need its large files.
const source=readFileSync('src/extensions/texlyre-busytex/live-engine.js','utf8');
type Reply={id:number;type:string;ok:boolean;reason?:string;[key:string]:unknown};
function worker(pipeline?:object){
  const replies:Reply[]=[],listeners:Array<(event:{data:unknown})=>Promise<void>>=[];
  class BusytexPipeline{compile(...parts:unknown[]){return Promise.resolve({ordinary:parts});}_run_cmd(){return null;}}
  const box:any=vm.createContext({TextDecoder,TextEncoder,performance,console,BusytexPipeline,postMessage:({live}:{live:Reply})=>replies.push(live),addEventListener:(_type:string,listener:(event:{data:unknown})=>Promise<void>)=>listeners.push(listener)});
  box.self=box;vm.runInContext(source,box);
  if(pipeline)box.pipeline=Object.assign(new BusytexPipeline(),{on_initialized_promise:Promise.resolve()},pipeline);
  const send=async(live:object)=>{await Promise.all(listeners.map(listener=>listener({data:{live}})));return replies.at(-1) as Reply;};
  return {...box.aztexLive,box,send,replies};
}
const {bodyStart,settleAt,placesIn,ranges,pageCount}=worker();
const bytes=(text:string)=>new TextEncoder().encode(text),plain=(value:unknown)=>JSON.parse(JSON.stringify(value));

test('the body starts at the first \\begin{document} that is not a comment',()=>{
  expect(bodyStart(bytes('% \\begin{document}\n\\begin{document}\n'))).toBe(19);
  expect(bodyStart(bytes('50\\% \\begin{document}'))).toBe(5);
  expect(bodyStart(bytes('no body here'))).toBe(-1);
});
test('places are counted in bytes, so Chinese text does not shift them',()=>{
  const text='% 中文\n\\begin{document}';
  expect(bodyStart(bytes(text))).toBe(Buffer.byteLength('% 中文\n'));
});
test('the last package is made to load before the checkpoint, not after it',()=>{
  const at=(text:string)=>{const all=bytes(text);return settleAt(all,bodyStart(all));};
  expect(at('\\usepackage{a}\n\\begin{document}')).toBe('\\usepackage{a}'.length);
  expect(at('\\usepackage{a} % why\n\\begin{document}')).toBe('\\usepackage{a}'.length);
  expect(at('\\usepackage{a}\n% note\n\\begin{document}')).toBe('\\usepackage{a}'.length);
  // Nothing is waiting here, or the place would be inside something.
  expect(at('\\usepackage{a}\n\n\\begin{document}')).toBe(-1);
  expect(at('\\makeatletter\n\\begin{document}')).toBe(-1);
  expect(at('\\usepackage{a}\\begin{document}')).toBe(-1);
});
test('a second checkpoint may only stand between finished things',()=>{
  const text='One.\n\nTwo {a\n\nb} three.\n\n\\begin{table}\n\nx\n\\end{table}\nFour % \\begin{x}\n\nEnd';
  expect(plain(placesIn(bytes(text),0)).map(({at}:{at:number})=>text.slice(0,at).split('\n').at(-2))).toEqual(['','','\\end{table}','']);
  expect(placesIn(bytes('a\\{\n\nb'),0)).toHaveLength(1);
});
test('the end of a slide is recognised',()=>{
  expect(plain(placesIn(bytes('\\begin{frame}\nx\n\\end{frame}\n'),0))).toEqual([{at:28,frame:true}]);
});
test('pages are asked for in the form the converter takes',()=>{
  expect(ranges([4,2,3,3,9])).toBe('2-4,9-9');expect(ranges([1])).toBe('1-1');
});
test('the number of pages is read from the log, also when TeX broke the line',()=>{
  expect(pageCount('Output written on main.xdv (26 pages, 91 bytes).')).toBe(26);
  expect(pageCount('Output written on main.pdf (1 pa\nge, 91 bytes).')).toBe(1);
  expect(pageCount('No pages of output.')).toBe(0);
});
test('a request before the engine is ready gets an answer, with its own number',async()=>{
  expect(await worker().send({id:7,type:'preview'})).toMatchObject({id:7,type:'preview',ok:false,reason:'not-started'});
});
test('reports that cannot be previewed say why',async()=>{
  const {send}=worker({}),main=(contents:string)=>[{path:'main.tex',contents}];
  expect(await send({id:1,type:'preview',main:'main.tex',engine:'luatex',files:main('')})).toMatchObject({ok:false,reason:'engine'});
  expect(await send({id:2,type:'preview',main:'other.tex',engine:'xetex',files:main('')})).toMatchObject({ok:false,reason:'no-main'});
  expect(await send({id:3,type:'preview',main:'main.tex',engine:'xetex',files:main('hello')})).toMatchObject({ok:false,reason:'no-body'});
  expect(await send({id:4,type:'pages',pages:[1]})).toMatchObject({ok:false,reason:'no-preview'});
});
test('without the live engine file the reader is told, and the ordinary compile stays',async()=>{
  const {send,box}=worker({}),files=[{path:'main.tex',contents:'\\begin{document}x\\end{document}'}];
  expect(await send({id:1,type:'prepare',main:'main.tex',engine:'xetex',files,wasm:'busytex-live.wasm'})).toMatchObject({ok:false,reason:'no-live-engine'});
  await expect(box.pipeline.compile(files,'main.tex')).resolves.toEqual({ordinary:[files,'main.tex']});
});
test('messages meant for others are left alone',async()=>{
  const {send,replies,box}=worker();await send(undefined as never);box.pipeline=null;expect(replies).toEqual([]);
});
