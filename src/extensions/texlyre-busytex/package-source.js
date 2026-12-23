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
  const OWN=/\.(?:aux|out|toc|lof|lot|bbl|blg|idx|ind|nav|snm|vrb|bcf|run\.xml|rty|bb|xbb|fontspec|synctex|log)$/i;
  // Files TeX merely looks for. Known packages arrive with all of theirs, so these
  // are asked outside only once a package has come from outside, or when our own
  // list could not be read and so cannot tell.
  const OPTIONAL=/\.(?:cfg|dfu|clo|ldf|vf|ofm|ovf)$/i,TFM=3,CID=45,CMAP=39;
  let outside=false;
  const absent=(format,name)=>{
    if(/[^\x20-\x7e]/.test(name)||OWN.test(name))return true;
    if((format===CID||format===CMAP)&&!/^(?:Uni|Adobe-|GB|B5|ETen|ETHK|HK|CNS|KSC|EUC|Ext|Add|Identity|H$|V$|9|8|7)/.test(name))return true;
    return !outside&&Boolean(index)&&!Object.hasOwn(index.names,name)&&OPTIONAL.test(name);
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
        const bytes=OWN.test(name)?undefined:find(format===TFM&&!name.includes('.')?`${name}.tfm`:name);
        if(bytes)this.answer={status:200,body:bytes.slice().buffer};
        else if(absent(format,name))this.answer={status:404,body:new ArrayBuffer(0)};
        this.package=/\.(?:sty|cls|tex)$/i.test(name)||format===TFM;
      }
      if(!this.answer)super.open(method,url,...rest);
    }
    // Setting these on a request that was never opened is not allowed.
    set timeout(value){if(!this.answer)super.timeout=Math.min(value,12000);}
    get timeout(){return super.timeout;}
    set responseType(value){if(!this.answer)super.responseType=value;}
    get responseType(){return super.responseType;}
    send(body){if(this.answer)return;super.send(body);if(this.package&&super.status===200)outside=true;}
    get status(){return this.answer?this.answer.status:super.status;}
    get response(){return this.answer?this.answer.body:super.response;}
  };
})();
