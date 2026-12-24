/* Aztex live engine v1. Runs inside the TeX worker, after the pipeline.
 *
 * Nearly all the time of a TeX pass goes into starting up and reading the
 * preamble. The live engine is the same TeX, rewritten so that it can stop in
 * the middle of reading a file (scripts/build-live-engine.mjs). It is stopped
 * exactly where the main file says \begin{document}; its memory is copied, and
 * each later pass puts the copy back and goes on from there with the new text.
 * The .aux file is read after that point, so references stay fresh.
 *
 * A checkpoint belongs to one engine, one preamble and the project files the
 * preamble read. When anything is unusual the ordinary full pass runs instead,
 * so a report never fails to compile because of this. Messages: docs/LIVE_ENGINE.md. */
(()=>{
  const TEX={
    xetex:{driver:'xetex_bibtex8_dvipdfmx',command:/^xelatex$/,output:'xdv',arguments:p=>['xelatex','-synctex=1','--no-shell-escape','--interaction=batchmode','--no-pdf','--fmt',p.fmt.xetex]},
    pdftex:{driver:'pdftex_bibtex8',command:/^pdflatex$/,output:'pdf',arguments:p=>['pdflatex','-synctex=1','--no-shell-escape','--interaction=nonstopmode','--output-format=pdf','--fmt',p.fmt.pdftex]},
  };
  const AUXILIARY=/\.(aux|out|toc|lof|lot|loa|nav|snm|vrb|idx|ind|bbl|bcf|run\.xml)$/i,UNWINDING=1,REWINDING=2,PAUSE_ROOM=1<<18;
  const PREVIEW='.aztex-preview.pdf',encoder=new TextEncoder(),now=()=>performance.now();
  const bytesOf=value=>typeof value==='string'?encoder.encode(value):value instanceof Uint8Array?value:new Uint8Array(value);
  const same=(a,b)=>{
    if(a===b)return true;if(a==null||b==null)return false;if(typeof a==='string'&&typeof b==='string')return false;
    const x=bytesOf(a),y=bytesOf(b);if(x.length!==y.length)return false;
    // Eight bytes at a time where both are laid out for it; pictures are large.
    let at=0;if(x.byteOffset%8===0&&y.byteOffset%8===0){const n=x.length>>3,p=new BigUint64Array(x.buffer,x.byteOffset,n),q=new BigUint64Array(y.buffer,y.byteOffset,n);for(let i=0;i<n;i++)if(p[i]!==q[i])return false;at=n<<3;}
    for(;at<x.length;at++)if(x[at]!==y[at])return false;return true;
  };
  /** Where \begin{document} starts, in bytes, or -1. One in a comment does not count. */
  const bodyStart=bytes=>{
    const text=new TextDecoder('latin1').decode(bytes);
    for(let at=text.indexOf('\\begin{document}');at>=0;at=text.indexOf('\\begin{document}',at+1)){
      const line=text.slice(text.lastIndexOf('\n',at)+1,at);if(!/(?:^|[^\\])(?:\\\\)*%/.test(line))return at;
    }
    return -1;
  };
  /** Where to slip in a \relax, in bytes, or -1. \usepackage{x} on the last line waits
   * for the next word before it does anything, as an option might follow; without
   * this the package would load again after every edit. */
  const settleAt=(bytes,end)=>{
    const lines=new TextDecoder('latin1').decode(bytes.subarray(0,end)).split('\n');let at=end-lines.at(-1).length;
    if(lines.at(-1).trim())return -1;
    for(let i=lines.length-2;i>=0;i--){
      at-=lines[i].length+1;const code=/^(?:[^%\\]|\\.)*/.exec(lines[i])[0].trimEnd();
      if(!lines[i].trim())return -1; // An empty line already ends the wait.
      if(code.trim())return /[}\]]$/.test(code)&&!/\\end\s*\{/.test(code)?at+code.length:-1;
    }
    return -1;
  };
  /** Places where TeX is between things: after an empty line or a finished
   * environment, outside every environment and brace. In bytes, in order. */
  const placesIn=(bytes,from,to=bytes.length)=>{
    const text=new TextDecoder('latin1').decode(bytes.subarray(from,to)),places=[];let depth=0;
    for(const {0:part,index} of text.matchAll(/%[^\n]*|\\begin\s*\{[^}\n]*\}|\\end\s*\{[^}\n]*\}(?:[ \t]*\n)?|\\[\s\S]|[{}]|\n(?:[ \t]*\n)+/g)){
      if(/^\\begin/.test(part)||part==='{')depth++;
      else if(/^\\end/.test(part)||part==='}')depth=Math.max(0,depth-1);
      if(depth===0&&part.endsWith('\n')&&part[0]!=='%')places.push({at:from+index+part.length,frame:/^\\end\s*\{frame\}/.test(part)});
    }
    return places;
  };
  const firstDifference=(a,b)=>{const end=Math.min(a.length,b.length);let at=0;while(at<end&&a[at]===b[at])at++;return at;};
  const lastDifference=(a,b)=>{let end=b.length,other=a.length;while(end>0&&other>0&&a[other-1]===b[end-1]){end--;other--;}return end;};
  const RELAX=encoder.encode('\\relax'),FINISH=encoder.encode('\\end{document}\n'),SLOW=400,SPREAD=3;
  const pageCount=log=>{const found=/Output written on [^(]*\((\d+) pages?/.exec(log.replace(/\n/g,''));return found?Number(found[1]):0;};
  /** [2,3,4,9] as "2-4,9-9", the form the converter takes. */
  const ranges=pages=>{const list=[...new Set(pages)].sort((a,b)=>a-b),out=[];for(const page of list){const last=out.at(-1);if(last&&page===last[1]+1)last[1]=page;else out.push([page,page]);}return out.map(([a,b])=>`${a}-${b}`).join(',');};

  /* Pictures. Plotting programs save every picture with a transparency layer in
   * which nothing is transparent. Both converters unpack such a picture, split it
   * and pack it again, for every page and every compile. The layer is taken off once
   * here, when it is really empty; the colours keep their exact values. */
  const through=async(bytes,stream)=>new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
  const CRC=Int32Array.from({length:256},(_,value)=>{for(let bit=0;bit<8;bit++)value=value&1?0xedb88320^(value>>>1):value>>>1;return value;});
  const joined=parts=>{const all=new Uint8Array(parts.reduce((sum,part)=>sum+part.length,0));let at=0;for(const part of parts){all.set(part,at);at+=part.length;}return all;};
  const chunk=(name,data)=>{const all=new Uint8Array(data.length+12),view=new DataView(all.buffer);view.setUint32(0,data.length);all.set(encoder.encode(name),4);all.set(data,8);let sum=-1;for(let at=4;at<data.length+8;at++)sum=CRC[(sum^all[at])&255]^(sum>>>8);view.setUint32(data.length+8,~sum);return all;};
  const PIXELS=[1e5,6e7],COLOURED=new Set(['gAMA','cHRM','sRGB','iCCP','cICP','tRNS','PLTE']);
  /** {light} is the same picture without its empty layer; {page} is a PDF page holding
   * the packed pixels as they are. Nothing is returned for what must stay as it is. */
  async function relieve(bytes){
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length);if(bytes.length<57||view.getUint32(0)!==0x89504e47)return {};
    const chunks=[];for(let at=8;at+12<=bytes.length;){const size=view.getUint32(at),name=String.fromCharCode(...bytes.subarray(at+4,at+8));if(at+12+size>bytes.length)return {};chunks.push([name,bytes.subarray(at+8,at+8+size)]);at+=size+12;if(name==='IEND')break;}
    const width=view.getUint32(16),height=view.getUint32(20),[depth,colour,,,laced]=bytes.subarray(24,29),pixels=width*height;
    if(depth!==8||laced||pixels<PIXELS[0]||pixels>PIXELS[1]||colour!==2&&colour!==6)return {};
    let packed=joined(chunks.filter(([name])=>name==='IDAT').map(([,data])=>data)),light;
    if(colour===6){
      // Every filter of this format works on each channel by itself, so a channel can
      // be read, and left out, without touching the others.
      const raw=await through(packed,new DecompressionStream('deflate')),line=width*4+1,rows=new Uint8Array((width*3+1)*height);if(raw.length!==line*height)return {};
      // Where everything so far was 255, each filter can only foresee one value.
      for(let y=0,at=0,out=0;y<height;y++){
        const filter=rows[out++]=raw[at++],above=y?255:0;if(filter>4)return {};
        const start=filter===0?0:filter===1?0:filter===3?above>>1:above,rest=filter===0?0:filter===1?255:filter===2?above:filter===3?(255+above)>>1:255;
        if((raw[at+3]+start&255)!==255)return {};
        const usual=255-rest;for(let i=at+7,end=at+width*4;i<end;i+=4)if(raw[i]!==usual)return {};
        for(const end=at+width*4;at<end;at+=4,out+=3){rows[out]=raw[at];rows[out+1]=raw[at+1];rows[out+2]=raw[at+2];}
      }
      packed=await through(rows,new CompressionStream('deflate'));const head=Uint8Array.from(chunks[0][1]);head[9]=2;let placed=false;
      light=joined([bytes.subarray(0,8),...chunks.flatMap(([name,data])=>name==='IHDR'?[chunk(name,head)]:name!=='IDAT'?[chunk(name,data)]:placed?[]:(placed=true,[chunk(name,packed)]))]);
    }
    if(chunks.some(([name])=>COLOURED.has(name)))return {light};
    // The size on paper, worked out as the converter does it for the picture itself.
    const density=chunks.find(([name])=>name==='pHYs')?.[1],per=at=>{const value=density?.[8]===1?new DataView(density.buffer,density.byteOffset).getUint32(at):0;return value?72/.0254/value:1;};
    const wide=(width*per(0)).toFixed(4),high=(height*per(4)).toFixed(4),draw=`${wide} 0 0 ${high} 0 0 cm /I Do`,parts=[encoder.encode('%PDF-1.5\n')],places=[];let size=parts[0].length;
    const object=(head,data)=>{places.push(size);for(const part of [encoder.encode(`${places.length} 0 obj\n${head}`),...data?[encoder.encode('\nstream\n'),data,encoder.encode('\nendstream')]:[],encoder.encode('\nendobj\n')]){parts.push(part);size+=part.length;}};
    object('<</Type/Catalog/Pages 2 0 R>>');object('<</Type/Pages/Count 1/Kids[3 0 R]>>');
    object(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${wide} ${high}]/Contents 4 0 R/Resources<</XObject<</I 5 0 R>>>>>>`);object(`<</Length ${draw.length}>>`,encoder.encode(draw));
    object(`<</Type/XObject/Subtype/Image/Width ${width}/Height ${height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/FlateDecode/DecodeParms<</Predictor 15/Colors 3/BitsPerComponent 8/Columns ${width}>>/Length ${packed.length}>>`,packed);
    parts.push(encoder.encode(`xref\n0 6\n0000000000 65535 f \n${places.map(at=>`${String(at).padStart(10,'0')} 00000 n \n`).join('')}trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n${size}\n%%EOF\n`));
    return {light,page:joined(parts)};
  }
  const pictures=new Map();
  /** Tells reports apart: most of them are called main.tex, so the app marks each one. */
  const projectKey=(contents,main,engine)=>`${contents==null?'':new TextDecoder().decode(bytesOf(contents))}\n${main}\n${TEX[engine].driver}\n`;
  /** The same files, with lighter pictures where that changes nothing to the eye. */
  async function lighten(files){
    if(!self.CompressionStream||!self.DecompressionStream)return files;
    const paths=new Set(files.map(file=>file.path));for(const path of pictures.keys())if(!paths.has(path))pictures.delete(path);
    return Promise.all(files.map(async file=>{
      if(!/\.png$/i.test(file.path)||file.contents==null||typeof file.contents==='string')return file;
      let known=pictures.get(file.path);
      if(!known||!same(known.from,file.contents)&&!same(known.light,file.contents)){const from=bytesOf(file.contents);known={from,...await relieve(from).catch(()=>({}))};pictures.set(file.path,known);}
      return known.light?{...file,contents:known.light}:file;
    }));
  }

  // Every engine started in this worker passes through here, live or not.
  const wrapped=new WeakMap();
  self.aztexLiveImports=(Module,imports)=>{
    const state={running:null},wasi=imports.wasi_snapshot_preview1,read=wasi.fd_read;wrapped.set(Module,state);
    return {...imports,wasi_snapshot_preview1:{...wasi,fd_read:(fd,list,count,written)=>state.running?state.running(read,fd,list,count,written):read(fd,list,count,written)}};
  };
  self.aztexLiveInstance=(Module,instance)=>{const state=wrapped.get(Module);if(state)state.wasm=instance.exports;};

  const BLOCK=1<<16;
  /** Copies the blocks of memory that differ from `under`, or that are not empty. */
  const photograph=(heap,top,under)=>{
    const count=Math.ceil(top/BLOCK),step=BLOCK/4,words=new Int32Array(heap.buffer,0,count*step),where=new Int32Array(count).fill(-1),below=under&&new Int32Array(under.data.buffer);
    let kept=0;
    for(let block=0;block<count;block++){
      const from=block*step,other=under&&block<under.where.length?under.where[block]:-1;let found=0;
      if(other<0)for(let j=from,end=from+step;j<end&&!found;j+=8)found=words[j]|words[j+1]|words[j+2]|words[j+3]|words[j+4]|words[j+5]|words[j+6]|words[j+7];
      else for(let j=from,k=other*step,end=from+step;j<end&&!found;j+=8,k+=8)found=(words[j]^below[k])|(words[j+1]^below[k+1])|(words[j+2]^below[k+2])|(words[j+3]^below[k+3])|(words[j+4]^below[k+4])|(words[j+5]^below[k+5])|(words[j+6]^below[k+6])|(words[j+7]^below[k+7]);
      if(found)where[block]=kept++;
    }
    const data=new Uint8Array(kept*BLOCK),runs=[];
    for(let block=0;block<count;block++)if(where[block]>=0){const last=runs.at(-1);if(last&&last.to===block*BLOCK)last.to+=BLOCK;else runs.push({from:block*BLOCK,to:(block+1)*BLOCK,at:where[block]*BLOCK});}
    for(const run of runs)data.set(heap.subarray(run.from,run.to),run.at);
    return {data,where,runs,top:count*BLOCK};
  };

  class LiveEngine{
    constructor(pipeline){this.pipeline=pipeline;this.applied=new Map();this.sound=new Map();this.refused=new Set();this.useCheckpoint=true;this.forget();}
    forget(){Object.assign(this,{base:null,checkpoint:null,nearby:null,along:[],edit:null,slow:false,high:0,used:false,project:null,last:null,pagesBefore:0});this.applied.clear();this.sound.clear();this.refused.clear();}
    /** Attaches to the running engine if that engine can pause. */
    async attach(){return this.attachTo(await this.pipeline.Module);}
    attachTo(Module){
      const state=Module&&wrapped.get(Module),wasm=state?.wasm;
      if(!wasm?.asyncify_start_unwind||!self.AZTEX_LIVE_ENGINE?.heapTop)return false;
      if(this.Module!==Module){this.forget();Object.assign(this,{Module,wasm,state});}
      return true;
    }
    heap(){return new Uint8Array(this.wasm.memory.buffer);}
    top(){return new DataView(this.wasm.memory.buffer).getUint32(self.AZTEX_LIVE_ENGINE.heapTop,true);}
    /** Puts back memory from photographs, each laid over the one before it, and
     * clears everything a later run used in between and above. */
    restore(...images){
      const heap=this.heap(),high=Math.max(this.high,this.top());let at=0;
      for(const run of images[0].runs){if(run.from>at)heap.fill(0,at,run.from);heap.set(images[0].data.subarray(run.at,run.at+run.to-run.from),run.from);at=run.to;}
      if(high>at)heap.fill(0,at,high);
      for(const image of images.slice(1))for(const run of image.runs)heap.set(image.data.subarray(run.at,run.at+run.to-run.from),run.from);
      this.high=Math.max(...images.map(image=>image.top));
    }
    /** The state in which any TeX program can be started. */
    clean(){
      if(!this.base){this.base=photograph(this.heap(),this.top());this.high=this.base.top;this.stack=this.wasm.emscripten_stack_get_current();}
      else if(this.used){this.restore(this.base);this.wasm._emscripten_stack_restore(this.stack);}
      this.used=false;
    }
    openFiles(){return this.Module.FS.streams.filter(stream=>stream&&stream.fd>2);}
    closeFiles(){for(const stream of this.openFiles())this.Module.FS.close(stream);}
    inProject(path){return path.startsWith(`${this.pipeline.project_dir}/`);}
    relative(path){return path.slice(this.pipeline.project_dir.length+1);}
    exists(path){return this.Module.FS.analyzePath(path).exists;}

    /** After a crash: forget the checkpoints, and make sure the engine is not left half paused. */
    failed(){
      this.checkpoint=this.nearby=null;this.along=[];this.used=true;
      for(const stop of [this.wasm.asyncify_stop_rewind,this.wasm.asyncify_stop_unwind])if(this.wasm.asyncify_get_state())try{stop();}catch{}
    }
    /** True when every function now waiting for this read can be stopped. */
    canPause(){
      const limit=Error.stackTraceLimit;Error.stackTraceLimit=1000;const stack=new Error().stack||'';Error.stackTraceLimit=limit;
      const known=this.rewritten??=new Set(self.AZTEX_LIVE_ENGINE.rewritten),calls=[...stack.matchAll(/wasm-function\[(\d+)\]/g)];
      return !/\binvoke_[a-z]+\b/.test(stack)&&calls.length>0&&calls.every(match=>known.has(Number(match[1])));
    }
    /** Answers a read with `bytes` that are not in the file. */
    serve(bytes,list,count,written){
      const view=new DataView(this.wasm.memory.buffer),heap=this.heap();let done=0;
      for(let i=0;i<count;i++)done+=view.getUint32(list+i*8+4,true);
      if(done<bytes.length)return false;done=0;
      for(let i=0;i<count&&done<bytes.length;i++){const at=view.getUint32(list+i*8,true),part=bytes.subarray(done,done+view.getUint32(list+i*8+4,true));heap.set(part,at);done+=part.length;}
      view.setUint32(written,done,true);return true;
    }
    /** Enough to tell later whether a file changed, without copying large fonts. */
    fingerprint(node,path){return {bytes:node.contents??new Uint8Array(),size:node.usedBytes,given:this.applied.get(this.relative(path))};}

    /** One TeX pass on the files now in the project folder. `near` allows starting
     * from, and leaving, a second checkpoint just before the last edit; `along` leaves
     * a few more on the way; `finish` ends the text early, at that place. */
    typeset(command,{near=false,along=[],finish=null}={}){
      const {FS}=this.Module,main=FS.lookupPath(command.at(-1),{follow:true}).node,stops=[];
      const point=near&&[this.nearby,...this.along].filter(point=>this.usable(point,command)).sort((a,b)=>b.progress-a.progress)[0]||this.usable(this.checkpoint,command);
      if(!point){
        this.checkpoint=this.nearby=null;this.along=[];const source=main.contents.subarray(0,main.usedBytes),at=bodyStart(source);
        if(at>0)stops.push({node:main,at,settle:settleAt(source,at),take:taken=>{this.checkpoint=taken;taken.taken=now();}});
      }
      const later=(place,take)=>{
        if(!place||this.refused.has(place.key)||point?.key===place.key||!this.exists(place.path))return;
        stops.push({node:FS.lookupPath(place.path,{follow:true}).node,at:place.at,settle:-1,key:place.key,take,refuse:()=>this.refused.add(place.key)});
      };
      if(near)later(this.edit,taken=>{this.nearby=taken;});
      if(along.length){this.along=this.along.filter(point=>this.usable(point,command));for(const place of along)if(!this.along.some(point=>point.key===place.key))later(place,taken=>{this.along.push(taken);});}
      const {Module}=this;Module.do_print=false;Module.output_stdout='';Module.output_stderr='';
      const result=this.run(command,point,stops,finish&&{node:main,at:finish});
      return {...result,stdout:Module.output_stdout,stderr:Module.output_stderr,from:point?point===this.checkpoint?'checkpoint':'nearby':'start'};
    }
    /** Runs TeX from `point`, or from the beginning, and photographs it at each stop. */
    run(command,point,stops,finish=null){
      const {FS}=this.Module,{wasm,state}=this,open=FS.open,settled=new WeakSet(),begun=now();
      // What this run has read from the project, and what it has written there.
      const read=new Map(point?.read),written=new Set(point?.written);
      let argc=point?.argc,argv=point?.argv,room=point?.room??0,stop,reason=stops.length||point?null:'no-body';
      if(point){
        this.restore(...point.under?[point.under.image,point.image]:[point.image]);wasm._emscripten_stack_restore(point.stack);
        for(const [path,contents] of point.files)FS.writeFile(path,contents);
        // The project folder may have been made anew since; go by name there.
        for(const {fd,path,flags,position,node,stream_ops} of point.streams)
          FS.createStream({node:this.inProject(path)?FS.lookupPath(path,{follow:true}).node:node,path,flags,position,seekable:true,stream_ops,ungotten:[],error:false},fd);
      }else this.clean();
      this.used=true;
      FS.open=(...args)=>{
        const stream=open.apply(FS,args),path=stream?.path;
        if(path&&this.inProject(path)&&!FS.isDir(stream.node.mode)){if(stream.isWrite)written.add(path);else if(!written.has(path)&&!read.has(path))read.set(path,this.fingerprint(stream.node,path));}
        return stream;
      };
      state.running=(original,fd,list,count,done)=>{
        if(wasm.asyncify_get_state()===REWINDING)wasm.asyncify_stop_rewind();
        const stream=FS.streams[fd],ahead=stops.filter(stop=>stop.node===stream?.node&&stop.at>=stream.position).sort((a,b)=>a.at-b.at);
        const next=ahead[0]??(finish?.node===stream?.node&&finish.at>=stream.position?finish:null);
        if(!next)return original(fd,list,count,done);
        if(stream.position===next.settle&&!settled.has(stream)&&this.serve(RELAX,list,count,done)){settled.add(stream);return 0;}
        // Let TeX read up to the stop and no further.
        if(stream.position<next.at){const size=next.node.usedBytes;next.node.usedBytes=stream.position<next.settle?next.settle:next.at;try{return original(fd,list,count,done);}finally{next.node.usedBytes=size;}}
        if(next===finish){if(!this.serve(FINISH,list,count,done))return original(fd,list,count,done);finish=null;return 0;}
        stops.splice(stops.indexOf(next),1);
        if(!this.canPause()){next.refuse?.();reason='cannot-pause';return original(fd,list,count,done);}
        if(!room){room=wasm.malloc(PAUSE_ROOM);}
        const view=new DataView(wasm.memory.buffer);view.setUint32(room,room+8,true);view.setUint32(room+4,room+PAUSE_ROOM,true);
        stop=next;wasm.asyncify_start_unwind(room);return 0;
      };
      try{
        if(point)wasm.asyncify_start_rewind(room);
        else{
          const words=[this.Module.thisProgram,...command].map(text=>{const bytes=encoder.encode(`${text}\0`),at=wasm._emscripten_stack_alloc(bytes.length);this.heap().set(bytes,at);return at;});
          argc=words.length;argv=wasm._emscripten_stack_alloc((argc+1)*4);const view=new DataView(wasm.memory.buffer);[...words,0].forEach((at,index)=>view.setUint32(argv+index*4,at,true));
        }
        for(;;){
          let status;
          try{status=wasm.__main_argc_argv(argc,argv);}catch(error){if(error?.name!=='ExitStatus')throw error;status=error.status;}
          if(wasm.asyncify_get_state()!==UNWINDING){this.Module._flush_streams();return {status,reason};}
          wasm.asyncify_stop_unwind();
          // The second checkpoint only keeps what differs from the first.
          const under=stop.key?this.checkpoint:null,streams=this.openFiles().map(({fd,path,flags,position,node,stream_ops})=>({fd,path,flags,position,node,stream_ops}));
          // Files still being read may have been edited since this run's own beginning.
          const seen=new Map(this.openFiles().filter(stream=>!stream.isWrite&&read.has(stream.path)).map(stream=>[stream.path,stream.position]));
          for(const path of seen.keys())read.set(path,this.fingerprint(FS.lookupPath(path,{follow:true}).node,path));
          stop.take({key:stop.key,under,image:photograph(this.heap(),this.top(),under?.image),stack:wasm.emscripten_stack_get_current(),argc,argv,room,streams,
            command:command.join('\n'),day:new Date().toDateString(),folder:FS.cwd(),paths:this.pathKey(),read:new Map(read),written:new Set(written),
            files:[...written].filter(path=>this.exists(path)).map(path=>[path,FS.readFile(path)]),begun:seen,progress:(point?.progress??0)+now()-begun});
          wasm.asyncify_start_rewind(room);
        }
      }catch(error){this.failed();throw error;}
      finally{FS.open=open;state.running=null;this.closeFiles();}
    }
    /** `point`, if nothing it depends on has changed. */
    usable(point,command){
      const {FS}=this.Module;
      if(!point||!this.useCheckpoint||point.under&&point.under!==this.checkpoint||point.command!==command.join('\n')||point.day!==new Date().toDateString()||point.folder!==FS.cwd()||point.paths!==this.pathKey())return null;
      for(const [path,before] of point.read){
        if(!this.exists(path))return null;
        const file=this.fingerprint(FS.lookupPath(path,{follow:true}).node,path);if(file.given!==undefined&&file.given===before.given)continue;
        // Of a file TeX is still reading, only the part it has seen matters.
        const seen=point.begun.get(path);
        if(seen===undefined?file.size!==before.size:file.size<seen)return null;
        const size=seen??file.size;if(!same(file.bytes.subarray(0,size),before.bytes.subarray(0,size)))return null;
        if(seen===undefined)point.read.set(path,file);
      }
      // The preamble must still end where it did.
      const name=command.at(-1),main=FS.lookupPath(name,{follow:true}).node;
      if(!point.key&&bodyStart(main.contents.subarray(0,main.usedBytes))!==point.begun.get(`${FS.cwd()}/${name}`))return null;
      return point;
    }
    pathKey(){return [...this.applied.keys()].filter(path=>path!=='.aztex-project'&&!AUXILIARY.test(path)).sort().join('\n');}

    /** Any other program (converter, BibTeX), started from the clean state. */
    program(command){this.clean();this.used=true;return this.Module.callMainWithRedirects([...command],false);}

    /** Brings the project folder up to date, touching only what changed. */
    sync(files,main,engine){
      const {FS,PATH}=this.Module,{project_dir:root}=this.pipeline,project=projectKey(files.find(file=>file.path==='.aztex-project')?.contents,main,engine);
      if(this.project!==project){
        if(FS.analyzePath(root).object.mount.mountpoint===root)FS.unmount(root);
        FS.mount(FS.filesystems.MEMFS,{},root);this.applied.clear();this.sound.clear();this.project=project;this.last=null;this.slow=false;this.pagesBefore=0;
      }
      this.finish=null;const wanted=new Map(files.map(file=>[file.path,file.contents])),fresh=!this.applied.size;
      for(const path of [...this.applied.keys()])if(!wanted.has(path)){const full=PATH.join(root,path);if(FS.analyzePath(full).exists)FS.unlink(full);this.applied.delete(path);}
      for(const [path,contents] of wanted){
        if(contents==null||(this.applied.has(path)&&same(this.applied.get(path),contents)))continue;
        const full=PATH.join(root,path);if(this.applied.has(path)&&/\.tex$/i.test(path))this.noteEdit(path,bytesOf(this.applied.get(path)),bytesOf(contents),main);
        this.pipeline.mkdir_p(FS,PATH,PATH.dirname(full));FS.writeFile(full,contents);this.applied.set(path,contents);
      }
      // References and contents come from the last exact compile of this project, also
      // when the ordinary engine made it (incremental-pipeline.js keeps them).
      if(fresh&&wanted.has('.aztex-project')){
        const left=[...this.pipeline._aztexAuxCache??[]].findLast(([key])=>key.startsWith(project))?.[1].files??[];
        for(const {path,contents} of left)if(!wanted.has(path)){const full=PATH.join(root,path);this.pipeline.mkdir_p(FS,PATH,PATH.dirname(full));FS.writeFile(full,contents);this.sound.set(full,contents);}
      }
      FS.chdir(PATH.join(root,PATH.dirname(main)));
    }
    /** Notes where the reader is working, so that the next pass leaves a checkpoint there. */
    noteEdit(path,before,after,main){
      const from=this.bodyFrom(path,after,main),start=firstDifference(before,after),line=after.lastIndexOf(10,start-1)+1;
      const place=placesIn(after,from,line).reverse().map(({at})=>this.place(path,at)).find(place=>!this.refused.has(place.key));
      this.edit=place??null;
      // Slides are pages of their own, so a pass may end after the edited one.
      const end=lastDifference(before,after),slides=path===main&&/^[^%\n]*\\documentclass\s*(?:\[[^\]]*\])?\s*\{beamer\}/m.test(new TextDecoder('latin1').decode(after.subarray(0,from)));
      this.finish=slides&&start>=from?placesIn(after,from).find(({at,frame})=>frame&&at>=Math.max(end,line))?.at??null:null;
    }
    bodyFrom(path,bytes,main){return path===main?bodyStart(bytes)+'\\begin{document}'.length:0;}
    place(path,at){return {path:this.Module.PATH.join(this.pipeline.project_dir,path),at,key:`${path}\n${at}`};}
    /** A few places spread over the main file, for reports that take long to typeset. */
    spread(main){
      const bytes=bytesOf(this.applied.get(main)),from=this.bodyFrom(main,bytes,main),places=placesIn(bytes,from),chosen=[];
      for(let part=1;part<=SPREAD;part++){const place=places.find(({at})=>at>=from+(bytes.length-from)*part/(SPREAD+1));if(place&&place.at!==chosen.at(-1))chosen.push(place.at);}
      return chosen.map(at=>this.place(main,at));
    }
    /** Auxiliary files TeX left behind; a broken pass must not spoil the next one. */
    auxiliaries(){
      const {FS,PATH}=this.Module,root=this.pipeline.project_dir,found=new Map();
      const walk=folder=>{for(const name of FS.readdir(folder)){if(name==='.'||name==='..')continue;const full=PATH.join(folder,name);if(FS.isDir(FS.stat(full).mode))walk(full);else if(AUXILIARY.test(name)&&!this.applied.has(full.slice(root.length+1)))found.set(full,Uint8Array.from(FS.readFile(full)));}};
      walk(root);return found;
    }
    putBack(){const {FS}=this.Module;for(const path of this.auxiliaries().keys())if(!this.sound.has(path))FS.unlink(path);for(const [path,contents] of this.sound)FS.writeFile(path,contents);}

    /** Typesets the text and converts only `pages`. Long slide shows end after the
     * edited slide unless `full` is asked for; the reply then says `partial`. */
    preview({files,main,engine,pages,full=false}){
      const start=now(),{FS,PATH}=this.Module,{pipeline}=this,kind=TEX[engine];
      if(bringFonts(files,this.Module))this.checkpoint=this.nearby=null;
      this.sync(files,main,engine);const synced=now();
      const name=PATH.basename(main),stem=name.replace(/\.tex$/i,''),read=path=>FS.analyzePath(path).exists?Uint8Array.from(FS.readFile(path)):null;
      for(const suffix of ['log','xdv','pdf','synctex.gz'])pipeline.remove(FS,`${stem}.${suffix}`);
      const partial=Boolean(!full&&this.slow&&this.finish&&this.pagesBefore);
      const pass=this.typeset([...kind.arguments(pipeline),name],{near:true,finish:partial?this.finish:null,along:full&&this.slow?this.spread(main):[]}),typeset=now();
      // How long the text alone takes, whether this pass read the preamble or not.
      if(pass.from!=='nearby'&&!partial&&this.checkpoint)this.slow=typeset-Math.max(synced,this.checkpoint.taken)>SLOW;
      const log=pipeline.read_all_text(FS,`${stem}.log`),count=pageCount(log),errors=[...log.matchAll(/^! .*$/gm)].map(match=>match[0]),complete=count>0&&!/Emergency stop|Fatal error occurred/.test(log);
      if(complete&&!errors.length&&!partial){this.sound=this.auxiliaries();this.pagesBefore=count;}else this.putBack();
      const result={ok:complete,exact:false,partial,from:pass.from,pageCount:partial?Math.max(count,this.pagesBefore):count,errors,log,rerun:!partial&&pipeline._needs_rerun(log),slow:this.slow,checkpoint:Boolean(this.checkpoint),reason:pass.reason??(complete?null:'stopped')};
      if(partial)result.pagesReady=count;
      if(complete){this.last={engine,stem,count,folder:FS.cwd()};result.synctex=read(`${stem}.synctex.gz`);if(pages!==false){const {pdf,pages:shown}=this.pages(pages);Object.assign(result,{pdf,pages:shown});}}
      result.timings={sync:synced-start,typeset:typeset-synced,convert:now()-typeset,total:now()-start};
      return result;
    }
    /** Runs `work` while the converter finds packed pixels in the place of pictures. */
    withPages(work){
      const {FS}=this.Module,changed=[];
      try{
        for(const [path,{page}] of pictures){const full=`${this.pipeline.project_dir}/${path}`;if(!page||!this.applied.has(path)||!this.exists(full))continue;const {node}=FS.lookupPath(full,{follow:true});changed.push([node,node.contents,node.usedBytes]);node.contents=page;node.usedBytes=page.length;}
        return work();
      }finally{for(const [node,contents,size] of changed){node.contents=contents;node.usedBytes=size;}}
    }
    /** Converts pages of the last preview, without typesetting again. */
    pages(pages){
      if(!this.last)return {ok:false,reason:'no-preview'};
      const {FS}=this.Module,{engine,stem,count,folder}=this.last;FS.chdir(folder);
      // pdfTeX writes a finished PDF by itself; there is nothing to convert.
      if(engine==='pdftex')return {ok:true,pdf:Uint8Array.from(FS.readFile(`${stem}.pdf`)),pages:null,pageCount:count};
      const list=[...new Set((pages?.length?pages:[1]).map(page=>Math.min(count,Math.max(1,Math.trunc(page)))))].sort((a,b)=>a-b);
      this.pipeline.remove(FS,PREVIEW);const {exit_code,stderr}=this.withPages(()=>this.program(['xdvipdfmx','-z','0','-s',ranges(list),'-o',PREVIEW,`${stem}.xdv`]));
      if(!FS.analyzePath(PREVIEW).exists)return {ok:false,reason:'convert',detail:stderr.slice(-500),exit_code,pageCount:count};
      const pdf=Uint8Array.from(FS.readFile(PREVIEW));FS.unlink(PREVIEW);return {ok:true,pdf,pages:list,pageCount:count};
    }
  }

  /* The exact compile keeps its own order of passes. With a live engine, each
   * TeX pass starts from the checkpoint when that is still valid. */
  const prototype=BusytexPipeline.prototype,compile=prototype.compile,command=prototype._run_cmd;
  prototype._run_cmd=function(Module,FS,cmd,messages,verbose,...rest){
    const live=this._aztexLive;if(!live?.compiling||!live.attachTo(Module))return command.call(this,Module,FS,cmd,messages,verbose,...rest);
    // pdfTeX is told "do not stop, write a PDF" only in its last pass. Saying so in
    // every pass changes nothing on paper and lets all passes share a checkpoint.
    if(cmd.join()===['pdflatex','-synctex=1','--no-shell-escape','--interaction=batchmode','--fmt',this.fmt.pdftex,cmd.at(-1)].join())cmd=[...TEX.pdftex.arguments(this),cmd.at(-1)];
    const known=Object.values(TEX).some(kind=>kind.command.test(cmd[0])),main=cmd.findIndex(word=>/\.tex$/i.test(word));
    const engine=Object.create(Module),heap={fill(){},set(){}};
    engine.HEAPU8=heap;engine.callMainWithRedirects=words=>{
      if(cmd[0]==='xdvipdfmx')return live.withPages(()=>live.program(words));
      if(!known||main!==cmd.length-1)return live.program(words);
      const {status,...result}=live.typeset(words);return {...result,exit_code:status};
    };
    return command.call(this,engine,FS,cmd,messages,verbose,...rest);
  };
  /** Fonts named in the text must be there before TeX starts looking. */
  const bringFonts=(files,Module)=>Module&&self.aztexFontsFor?.(files.filter(file=>/\.(?:tex|sty|cls)$/i.test(file.path)&&file.contents!=null).map(file=>typeof file.contents==='string'?file.contents:new TextDecoder().decode(file.contents)),Module.FS);
  let queue=Promise.resolve();
  /** One thing at a time: a preview and a compile share the same memory. */
  const alone=work=>{const result=queue.then(work,work);queue=result.catch(()=>{});return result;};
  prototype.compile=function(files,main,...args){
    return alone(async()=>{
      files=await lighten(files);
      const added=bringFonts(files,await this.Module),live=this._aztexLive;if(!live||!await live.attach())return compile.call(this,files,main,...args);
      // The pipeline itself copies this state and expects to find it.
      if(added)live.checkpoint=live.nearby=null;
      live.clean();const engine=Object.keys(TEX).find(name=>TEX[name].driver===args[5]);
      live.applied=new Map(files.map(file=>[file.path,file.contents]));live.sound.clear();live.last=null;live.project=engine?projectKey(live.applied.get('.aztex-project'),main,engine):null;
      live.compiling=true;
      try{
        const result=await compile.call(this,files,main,...args);
        if(await live.attach()&&live.project){if(result.exit_code===0&&!/^! /m.test(result.log))live.sound=live.auxiliaries();else live.project=null;}
        return result;
      }catch(error){
        // Whatever went wrong, the reader still gets an ordinary compile.
        console.warn('Live engine: compiling from the start instead',error);
        live.failed();live.clean();live.project=null;live.compiling=false;
        return compile.call(this,files,main,...args);
      }finally{live.compiling=false;live.clean();}
    });
  };

  /** Replaces the plain engine by the one that can pause; keeps it if that fails. */
  async function start(pipeline,url){
    const live=pipeline._aztexLive??=new LiveEngine(pipeline);if(await live.attach())return live;
    if(!url||!self.AZTEX_LIVE_ENGINE)throw Object.assign(new Error('The live engine is not available.'),{reason:'no-live-engine'});
    const before=pipeline.Module,previous=pipeline.wasm_module_promise,current=await before;
    try{
      const response=await fetch(url);if(!response.ok)throw new Error(`HTTP ${response.status}: ${url}`);
      pipeline.wasm_module_promise=Promise.resolve(WebAssembly.compileStreaming?await WebAssembly.compileStreaming(response):await WebAssembly.compile(await response.arrayBuffer()));
      pipeline.Module=pipeline.reload_module(pipeline.env,pipeline.project_dir,current?.data_packages_js??pipeline.preload_data_packages_js,false);
      const Module=await pipeline.Module;if(current?.ENV.TEXLIVE_REMOTE_ENDPOINT)Module.ENV.TEXLIVE_REMOTE_ENDPOINT=current.ENV.TEXLIVE_REMOTE_ENDPOINT;
      if(!await live.attach())throw new Error('This engine cannot pause.');return live;
    }catch(error){pipeline.wasm_module_promise=previous;pipeline.Module=before;delete pipeline._aztexLive;throw error;}
  }
  /* Project files are kept here between messages, so that an edit only has to
   * send the file that changed. */
  let project={files:new Map(),main:'',engine:'xetex'},newest=0;
  const remember=request=>{
    if(request.files)project={files:new Map(),main:request.main,engine:request.engine??'xetex'};
    if(request.main)project.main=request.main;if(request.engine)project.engine=request.engine;
    for(const file of [...(request.files??[]),...(request.changes??[])])project.files.set(file.path,file.contents);
    for(const path of request.removed??[])project.files.delete(path);
  };
  const list=()=>[...project.files].map(([path,contents])=>({path,contents}));
  async function answer(pipeline,request){
    const {type}=request;
    // Only fills the store of engine pieces, so nothing else has to wait for a download.
    if(type==='load'){const response=await fetch(request.wasm);if(!response.ok)throw Object.assign(new Error(`HTTP ${response.status}`),{reason:'no-live-engine'});await response.arrayBuffer();return {ok:true};}
    if(type==='release'){return alone(async()=>{const live=pipeline._aztexLive;if(live&&await live.attach()){live.clean();live.checkpoint=live.nearby=live.last=null;live.along=[];}return {ok:true};});}
    if(type==='pages')return alone(async()=>{const live=pipeline._aztexLive;return live&&await live.attach()?live.pages(request.pages):{ok:false,reason:'no-preview'};});
    remember(request);
    if(type==='compile')return pipeline.compile(list(),project.main,null,null,null,null,'silent',TEX[project.engine]?.driver??request.driver,[],request.remote_endpoint);
    if(!TEX[project.engine])return {ok:false,reason:'engine'};
    const main=project.files.get(project.main);if(main===undefined)return {ok:false,reason:'no-main'};
    if(bodyStart(bytesOf(main))<0)return {ok:false,reason:'no-body'};
    const mine=type==='preview'?++newest:0;
    return alone(async()=>{
      // Typing is faster than typesetting: only the latest text is worth showing.
      if(type==='preview'&&mine!==newest)return {ok:false,superseded:true};
      const live=await start(pipeline,request.wasm);
      if(request.remote_endpoint)live.Module.ENV.TEXLIVE_REMOTE_ENDPOINT=request.remote_endpoint;
      const files=await lighten(list()),show=()=>live.preview({files,main:project.main,engine:project.engine,pages:type==='prepare'?false:request.pages,full:type==='prepare'||request.full});
      let result=show();
      // A report found to be slow gets its extra checkpoints right away.
      if(type==='prepare'&&result.ok&&live.slow&&!live.along.length)result=show();
      return type==='prepare'?{ok:result.checkpoint,reason:result.reason,pageCount:result.pageCount,errors:result.errors,timings:result.timings}:result;
    });
  }
  self.aztexLive={start,answer,LiveEngine,bodyStart,settleAt,placesIn,ranges,pageCount,relieve,lighten};
  self.addEventListener?.('message',async event=>{
    const request=event.data?.live;if(!request)return;
    let reply;
    try{if(!self.pipeline)throw Object.assign(new Error('The engine has not been started.'),{reason:'not-started'});await self.pipeline.on_initialized_promise;reply=await answer(self.pipeline,request);}
    catch(error){reply={ok:false,reason:error?.reason??'failed',error:String(error?.stack??error)};}
    self.postMessage({live:{id:request.id,type:request.type,...reply}});
  });
})();
