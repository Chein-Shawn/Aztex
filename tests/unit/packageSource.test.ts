import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync('src/extensions/texlyre-busytex/package-source.js','utf8');
const b64=(text:string)=>Buffer.from(text).toString('base64');
function worker(pages:Record<string,string>){
  const asked:string[]=[];
  // As in a browser, these live on the prototype, where a subclass can reach them.
  class Base{_status=0;_response:any=null;responseText='';_timeout=0;_responseType='';url='';
    get status(){return this._status;}get response(){return this._response;}
    get timeout(){return this._timeout;}set timeout(v){this._timeout=v;}get responseType(){return this._responseType;}set responseType(v){this._responseType=v;}
    open(_m:string,url:string){this.url=url;}
    send(){asked.push(this.url);const body=pages[this.url];this._status=body===undefined?404:200;this.responseText=body??'';this._response=new TextEncoder().encode(body??'').buffer;}}
  const box:any=vm.createContext({AZTEX_ENGINE_MIRROR:{base:'https://mirror.test',packages:'index'},XMLHttpRequest:Base,atob,Uint8Array,ArrayBuffer,JSON,Map,Set});
  box.self=box;vm.runInContext(source,box);
  const ask=(format:number,name:string)=>{const request=new box.XMLHttpRequest();request.open('GET',`https://texlive2026.texlyre.org/${format}/${encodeURIComponent(name)}`,false);request.timeout=30000;request.responseType='arraybuffer';request.send();return {status:request.status,text:Buffer.from(request.response).toString()};};
  return {ask,asked};
}
const pages={
  'https://mirror.test/pkg/index.json':JSON.stringify({bundles:['aa'],names:{'one.sty':0,'two.def':0}}),
  'https://mirror.test/pkg/aa.json':JSON.stringify({'one.sty':b64('first é'),'two.def':b64('second')}),
  'https://texlive2026.texlyre.org/26/rare.sty':'rare',
};
test('a package arrives whole on the first question about it',()=>{
  const {ask,asked}=worker(pages);
  expect(ask(26,'one.sty')).toEqual({status:200,text:'first é'});expect(ask(26,'two.def')).toEqual({status:200,text:'second'});expect(ask(26,'one.sty').status).toBe(200);
  expect(asked).toEqual(['https://mirror.test/pkg/index.json','https://mirror.test/pkg/aa.json']);
});
test('names of the reader\'s own files are never sent anywhere',()=>{
  const {ask,asked}=worker(pages);
  for(const [format,name] of [[26,'photo.bb'],[26,'高溫爐.pdf'],[26,'main.aux'],[26,'MyFont.fontspec'],[45,'cmr10'],[45,'MyFont-UTF16'],[20,'cmr10.ofm'],[33,'cmr10.vf'],[26,'hyperref.cfg']] as const)expect(ask(format,name).status).toBe(404);
  expect(asked.filter(url=>!url.startsWith('https://mirror.test'))).toEqual([]);
});
test('a package from outside may bring its own settings and fonts',()=>{
  const {ask,asked}=worker(pages);ask(26,'rare.cfg');expect(asked.some(url=>url.endsWith('rare.cfg'))).toBe(false);
  ask(26,'rare.sty');ask(26,'rare.cfg');expect(asked.some(url=>url.endsWith('rare.cfg'))).toBe(true);
});
test('a font metric is asked for without its extension',()=>{
  const {ask}=worker({'https://mirror.test/pkg/index.json':JSON.stringify({bundles:['ff'],names:{'yinit.tfm':0}}),'https://mirror.test/pkg/ff.json':JSON.stringify({'yinit.tfm':b64('metric')})});
  expect(ask(3,'yinit')).toEqual({status:200,text:'metric'});
});
test('anything else still comes from the public TeX service',()=>{
  const {ask,asked}=worker(pages);
  expect(ask(26,'rare.sty')).toEqual({status:200,text:'rare'});expect(ask(3,'yinit.tfm').status).toBe(404);expect(ask(45,'UniGB-UTF16-H').status).toBe(404);
  expect(asked.slice(1)).toEqual(['https://texlive2026.texlyre.org/26/rare.sty','https://texlive2026.texlyre.org/3/yinit.tfm','https://texlive2026.texlyre.org/45/UniGB-UTF16-H']);
});
test('a mirror that is down changes nothing for the reader',()=>{
  const {ask}=worker({'https://texlive2026.texlyre.org/26/one.sty':'from the service'});
  expect(ask(26,'one.sty')).toEqual({status:200,text:'from the service'});
});
test('language files are still fetched when our own list cannot be read',()=>{
  const {ask}=worker({'https://texlive2026.texlyre.org/26/french.ldf':'french'});
  expect(ask(26,'french.ldf')).toEqual({status:200,text:'french'});
});
