/* Aztex engine mirror v1. Runs first inside the TeX worker.
 *
 * The TeX files are large and the site's own host serves them slowly, so they
 * are also published in pieces on a faster host. This fetches the pieces side by
 * side, checks each against the hash built into the app, and hands the loader an
 * ordinary response. A piece that fails for any reason is taken from the site's
 * own copy instead, so the mirror can disappear without breaking a compile. */
(()=>{
  const mirror=self.AZTEX_ENGINE_MIRROR;
  if(!mirror||typeof DecompressionStream==='undefined'||!self.crypto?.subtle)return;
  const nativeFetch=self.fetch.bind(self),STORE='tex-engine-pieces',PARALLEL=6,STALLED=20000;
  const hex=buffer=>Array.from(new Uint8Array(buffer),byte=>byte.toString(16).padStart(2,'0')).join('');
  const matches=async(bytes,hash)=>hex(await crypto.subtle.digest('SHA-256',bytes))===hash;

  let active=0;const queue=[];
  const slot=async work=>{
    if(active>=PARALLEL)await new Promise(resolve=>queue.push(resolve));else active++;
    try{return await work();}finally{const next=queue.shift();if(next)next();else active--;}
  };
  // A connection that hangs should not hold up the report: give up on it when
  // nothing arrives for a while, however slow a steady download may be.
  const download=async url=>{
    const control=new AbortController();let timer;
    const alive=()=>{clearTimeout(timer);timer=setTimeout(()=>control.abort(),STALLED);};
    try{
      alive();const response=await nativeFetch(url,{credentials:'omit',referrerPolicy:'no-referrer',signal:control.signal});
      if(!response.ok)throw new Error(`HTTP ${response.status}`);
      const chunks=[];let size=0;
      for(const reader=response.body.getReader();;){alive();const {done,value}=await reader.read();if(done)break;chunks.push(value);size+=value.length;}
      const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
      return bytes;
    }finally{clearTimeout(timer);}
  };
  const unpack=async bytes=>new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  // TeX data is already kept by its loader; the engine itself is kept here so
  // that compiling still works offline.
  const store=keep=>keep&&self.caches?caches.open(STORE).catch(()=>null):Promise.resolve(null);
  const piece=(hash,keep)=>slot(async()=>{
    const url=`${mirror.base}/${hash}.gz`,cache=await store(keep);
    const saved=await cache?.match(url).catch(()=>undefined);
    if(saved){const bytes=new Uint8Array(await saved.arrayBuffer());if(await matches(bytes,hash))return unpack(bytes);}
    const bytes=await download(url);
    if(!await matches(bytes,hash))throw new Error('Unexpected contents');
    await cache?.put(url,new Response(bytes)).catch(()=>{});
    return unpack(bytes);
  });
  const entry=input=>{
    const url=new URL(typeof input==='string'?input:input.url,self.location.href);
    const name=url.pathname.split('/').pop();
    return url.origin===self.location.origin&&Object.hasOwn(mirror.files,name)?{name,url:url.href,...mirror.files[name]}:undefined;
  };
  const TYPES={wasm:'application/wasm',js:'text/javascript'};
  function open(file,init){
    const keep=!file.name.endsWith('.data');
    let original;
    const fromSite=()=>original??=nativeFetch(file.url,init).then(response=>{if(!response.ok)throw new Error(`HTTP ${response.status}: ${file.url}`);return response.arrayBuffer();});
    const pieces=file.parts.map((hash,index)=>{
      const start=index*mirror.partSize,size=Math.min(mirror.partSize,file.size-start);
      const ready=piece(hash,keep).then(bytes=>{if(bytes.length!==size)throw new Error('Unexpected size');return bytes;})
        .catch(async error=>{console.warn(`Engine mirror: using the site's copy of ${file.name}`,error);return new Uint8Array(await fromSite(),start,size);});
      ready.catch(()=>{});return ready;
    });
    let next=0;
    const body=new ReadableStream({async pull(controller){
      if(next===pieces.length){controller.close();return;}
      const bytes=await pieces[next];pieces[next++]=undefined;controller.enqueue(bytes);
    }},{highWaterMark:0});
    return new Response(body,{headers:{'Content-Type':TYPES[file.name.split('.').pop()]||'application/octet-stream','Content-Length':String(file.size)}});
  }
  self.fetch=(input,init)=>{const file=entry(input);return file?Promise.resolve(open(file,init)):nativeFetch(input,init);};
  // Drop pieces that belong to an older engine.
  store(true).then(async cache=>{
    if(!cache)return;const current=new Set(Object.values(mirror.files).flatMap(file=>file.parts));
    for(const request of await cache.keys())if(!current.has(request.url.split('/').pop().replace('.gz','')))await cache.delete(request);
  }).catch(()=>{});
  self.aztexImportScript=async source=>{
    if(!entry(source))return self.importScripts(source);
    const url=URL.createObjectURL(new Blob([await (await self.fetch(source)).arrayBuffer()],{type:'text/javascript'}));
    try{self.importScripts(url);}finally{URL.revokeObjectURL(url);}
  };
})();
