/** @jest-environment node */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {gzipSync} from 'node:zlib';

const code=fs.readFileSync(path.join(__dirname,'../../src/extensions/texlyre-busytex/engine-mirror.js'),'utf8');
const SITE='https://www.example.test',BASE='https://mirror.test';
const content=Buffer.from('0123456789abcdefghijXYZ'),partSize=10;
const packed=[0,10,20].map(offset=>gzipSync(content.subarray(offset,offset+partSize)));
const hashes=packed.map(bytes=>crypto.createHash('sha256').update(bytes).digest('hex'));

function setup(answer:(url:string)=>Response|Promise<Response>) {
  const calls:string[]=[],saved=new Map<string,Uint8Array>();
  const cache={match:async(url:string)=>saved.has(url)?new Response(saved.get(url) as any):undefined,put:async(url:string,response:Response)=>{saved.set(url,new Uint8Array(await response.arrayBuffer()));},
    keys:async()=>[...saved.keys()].map(url=>({url})),delete:async(request:any)=>saved.delete(request.url)};
  const self:any={location:{href:`${SITE}/AzTex/core/busytex/busytex_worker.js`,origin:SITE},crypto:crypto.webcrypto,caches:{open:async()=>cache},
    fetch:async(input:string)=>{calls.push(input);return answer(input);},
    AZTEX_ENGINE_MIRROR:{base:BASE,partSize,files:{'tex.data':{size:content.length,parts:hashes},'busytex.js':{size:content.length,parts:hashes}}}};
  vm.runInNewContext(code,{self,caches:self.caches,crypto:crypto.webcrypto,URL,Blob,Response,ReadableStream,DecompressionStream,AbortController,Uint8Array,Array,Object,Set,Promise,Error,String,Math,setTimeout,clearTimeout,console:{warn(){}}});
  return {self,calls,saved};
}
const mirror=(url:string)=>new Response(packed[hashes.findIndex(hash=>url.includes(hash))] as any);
const site=()=>new Response(content as any);
const read=async(self:any,name='tex.data')=>Buffer.from(await (await self.fetch(`${SITE}/AzTex/core/busytex/${name}`)).arrayBuffer()).toString();

test('rebuilds a file from its pieces, in order, without touching the site copy',async()=>{
  const {self,calls}=setup(mirror),response=await self.fetch('/AzTex/core/busytex/tex.data');
  expect(response.headers.get('Content-Length')).toBe(String(content.length));
  expect(Buffer.from(await response.arrayBuffer()).toString()).toBe(content.toString());
  expect(calls).toHaveLength(3);expect(calls.every(url=>url.startsWith(BASE))).toBe(true);
});
test.each([
  ['the mirror is unreachable',()=>{throw new TypeError('offline');}],
  ['the mirror answers with an error',()=>new Response('no',{status:404})],
  ['a piece was changed',()=>new Response(gzipSync('9999999999') as any)],
])('uses the site copy once when %s',async(_name,broken)=>{
  const {self,calls}=setup(url=>url.startsWith(BASE)?broken():site());
  expect(await read(self)).toBe(content.toString());expect(calls.filter(url=>url.startsWith(SITE))).toHaveLength(1);
});
test('replaces only the piece that failed',async()=>{
  const {self}=setup(url=>url.includes(hashes[1])?new Response('',{status:500}):url.startsWith(BASE)?mirror(url):site());
  expect(await read(self)).toBe(content.toString());
});
test('reports a failure when neither source works',async()=>{
  const {self}=setup(()=>new Response('',{status:503}));await expect(read(self)).rejects.toThrow('503');
});
test('keeps the engine for offline use, but leaves TeX data to its own loader',async()=>{
  const {self,calls,saved}=setup(mirror);await read(self,'busytex.js');expect(saved.size).toBe(3);
  calls.length=0;expect(await read(self,'busytex.js')).toBe(content.toString());expect(calls).toHaveLength(0);
  const other=setup(mirror);await read(other.self);expect(other.saved.size).toBe(0);
});
test('leaves every other request alone',async()=>{
  const {self,calls}=setup(()=>new Response('package'));
  expect(await (await self.fetch('https://texlive.example/tex.data')).text()).toBe('package');
  expect(await (await self.fetch(`${SITE}/AzTex/core/busytex/other.js`)).text()).toBe('package');expect(calls).toHaveLength(2);
});
