import {HttpError,MAX_FILE,bytes64} from './model';
// Stream GitHub's base64 JSON payload without materializing large font/image files.
export function blobBody(request:Request):{body:ReadableStream<Uint8Array>;size:()=>number} {
  const reader=request.body?.getReader();let count=0,tail=new Uint8Array(),started=false,finished=false;
  const encoder=new TextEncoder();
  const body=new ReadableStream<Uint8Array>({
    async pull(controller) {
      if(!started){started=true;controller.enqueue(encoder.encode('{"encoding":"base64","content":"'));return;}
      if(finished){controller.close();return;}
      while(true) {
        const result=reader?await reader.read():{done:true,value:undefined};
        if(result.done){finished=true;if(tail.length)controller.enqueue(encoder.encode(bytes64(tail)));controller.enqueue(encoder.encode('"}'));controller.close();return;}
        count+=result.value.byteLength;
        if(count>MAX_FILE){await reader?.cancel();controller.error(new HttpError(413,'File exceeds 25 MiB'));return;}
        const combined=new Uint8Array(tail.length+result.value.length);combined.set(tail);combined.set(result.value,tail.length);
        const complete=combined.length-combined.length%3;
        tail=combined.slice(complete);
        if(complete){controller.enqueue(encoder.encode(bytes64(combined.subarray(0,complete))));return;}
        // A one- or two-byte input chunk cannot produce a base64 group yet.
        // Keep reading rather than leaving the downstream consumer waiting.
      }
    },
    async cancel(){await reader?.cancel();}
  });
  return {body,size:()=>count};
}
