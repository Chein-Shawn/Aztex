/* Aztex package source v1. Runs inside the TeX worker, before the engine.
 *
 * TeX asks for files it does not have one at a time, and also asks for files
 * that cannot exist, such as "photo.bb" for every picture. Each question used
 * to be a request to a public TeX service. Here a package arrives whole, from
 * the project's own host, on the first question about it; questions with a
 * known answer are not sent, so names of the reader's files stay here; and the
 * public service is asked only about what is left. */
(()=>{
  const mirror=self.AZTEX_ENGINE_MIRROR,Native=self.XMLHttpRequest;
  if(!mirror?.packages||!Native)return;
  // Files TeX writes itself or probes beside a picture or font. No package has them.
  const OWN=/\.(?:aux|out|toc|lof|lot|bbl|blg|idx|ind|nav|snm|vrb|bcf|run\.xml|rty|bb|xbb|bbx\.lock|fontspec|synctex|log)$/i;
  const LOCAL=new Set(['natbib.cfg','hyperref.cfg','gettitlestring.cfg','rerunfilecheck.cfg','graphics.cfg.local','xeCJK.cfg.local']);
  const TEXT=26,OFM=20,CID=45,CMAP=39;
  const absent=(format,name)=>{
    if(/[^\x20-\x7e]/.test(name))return true;
    if(format===TEXT)return OWN.test(name)||LOCAL.has(name);
    // Classic and Latin Modern fonts have neither Omega metrics nor CJK maps.
    if(format===OFM||format===CID||format===CMAP)return /^(?:cm|ec|tc|lm|ms[ab]m|eu[fsre]|rm-|cs-|qx-|ts1|t1)/.test(name)||/-(?:UTF16|UCS2)$/.test(name)&&!/^Adobe-/.test(name);
    return false;
  };
  const ask=id=>{
    const request=new Native();request.open('GET',`${mirror.base}/pkg/${id}.json`,false);request.send(null);
    if(request.status!==200)throw new Error(`HTTP ${request.status}`);
    return JSON.parse(request.responseText);
  };
  let index;const files=new Map(),loaded=new Set();
  const find=name=>{
    if(files.has(name))return files.get(name);
    if(index===undefined)try{index=ask(mirror.packages);}catch{index=null;}
    const number=index&&Object.hasOwn(index.names,name)?index.names[name]:undefined;
    if(number===undefined||loaded.has(number))return undefined;
    loaded.add(number);
    try{for(const [file,packed] of Object.entries(ask(index.bundles[number])))if(!files.has(file))files.set(file,Uint8Array.from(atob(packed),letter=>letter.charCodeAt(0)));}
    catch{return undefined;}
    return files.get(name);
  };
  self.XMLHttpRequest=class extends Native{
    open(method,url,...rest){
      this.answer=undefined;
      const question=rest[0]===false&&method==='GET'&&/^https?:\/\/[^/]*texlive[^/]*\/(\d+)\/([^/?#]+)$/.exec(url);
      if(question){
        const format=Number(question[1]),name=decodeURIComponent(question[2]);
        if(absent(format,name))this.answer={status:404,body:new ArrayBuffer(0)};
        else if(format===TEXT){const bytes=find(name);if(bytes)this.answer={status:200,body:bytes.slice().buffer};}
      }
      if(!this.answer)super.open(method,url,...rest);
    }
    // Setting these on a request that was never opened is not allowed.
    set timeout(value){if(!this.answer)super.timeout=value;}
    get timeout(){return super.timeout;}
    set responseType(value){if(!this.answer)super.responseType=value;}
    get responseType(){return super.responseType;}
    send(body){if(!this.answer)super.send(body);}
    get status(){return this.answer?this.answer.status:super.status;}
    get response(){return this.answer?this.answer.body:super.response;}
  };
})();
