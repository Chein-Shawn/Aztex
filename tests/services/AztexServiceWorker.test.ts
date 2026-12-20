/** @jest-environment node */
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
test('activation prunes only Aztex caches and preserves the original website caches',async()=>{
  const handlers:Record<string,(event:any)=>void>={},removed:string[]=[];let completed:Promise<void>|undefined;
  const source=readFileSync('public/sw.js','utf8'),current=source.match(/const CACHE_NAME = `([^`]+)`/)![1];
  runInNewContext(source,{URL,console:{log(){},warn(){},error(){}},self:{location:{origin:'https://www.vocaldive.com'},clients:{claim:async()=>{}},addEventListener:(name:string,handler:any)=>handlers[name]=handler},caches:{keys:async()=>[current,'aztex-fonts-v1','aztex-vold','texlyre-vold','vocaldive-offline','other-app-cache'],delete:async(name:string)=>{removed.push(name);return true;}}});
  handlers.activate({waitUntil:(promise:Promise<void>)=>completed=promise});await completed;expect(removed.sort()).toEqual(['aztex-vold','texlyre-vold']);expect(source).toContain("const BASE_PATH = '/latex/';");
});
