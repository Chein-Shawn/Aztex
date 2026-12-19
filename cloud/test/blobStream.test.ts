import assert from 'node:assert/strict';
import {test} from 'node:test';
import {blobBody} from '../src/blobStream';

test('streaming binary uploads preserve bytes across base64 chunk boundaries',async()=>{
  for(const length of [0,1,2,3,37,32771]) {
    const bytes=Uint8Array.from({length},(_,i)=>(i*53)%256);let index=0;
    const source=new ReadableStream({pull(controller){if(index===bytes.length){controller.close();return;}const end=Math.min(index+7,bytes.length);controller.enqueue(bytes.slice(index,end));index=end;}});
    const request=new Request('https://internal/upload',{method:'PUT',body:source,duplex:'half'} as any);
    const upload=blobBody(request as any);
    const payload=await new Response(upload.body).json() as any;
    assert.equal(payload.encoding,'base64');assert.deepEqual(Buffer.from(payload.content,'base64'),Buffer.from(bytes));assert.equal(upload.size(),bytes.length);
  }
});
