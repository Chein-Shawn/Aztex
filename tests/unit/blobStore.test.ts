/** @jest-environment node */
import {serialize,deserialize} from 'node:v8';
import 'fake-indexeddb/auto';
import {forgetBlobs,keepBlob,keepTree,readBlob,readTree,trimBlobs} from '../../src/components/lab/blobStore';
const sha=(n:number)=>n.toString(16).padStart(40,'0');
beforeEach(async()=>{global.structuredClone=value=>deserialize(serialize(value));await forgetBlobs();});
test('a file fetched once is read back from this device, byte for byte',async()=>{
  expect(await readBlob(sha(1))).toBeUndefined();
  await keepBlob(sha(1),new Uint8Array([0,255,7]));expect([...(await readBlob(sha(1)))!]).toEqual([0,255,7]);
});
test('the file list of a commit is remembered with its report',async()=>{
  await keepTree(sha(2),'report',{'main.tex':sha(1)});expect(await readTree(sha(2))).toMatchObject({id:'report',tree:{'main.tex':sha(1)}});
});
test('signing out leaves nothing of the reports behind',async()=>{
  await keepBlob(sha(1),new Uint8Array([1]));await keepTree(sha(2),'report',{});await trimBlobs();
  expect(await readBlob(sha(1))).toBeDefined();expect(await readTree(sha(2))).toBeDefined();
  await forgetBlobs();
  expect(await readBlob(sha(1))).toBeUndefined();expect(await readTree(sha(2))).toBeUndefined();
});
