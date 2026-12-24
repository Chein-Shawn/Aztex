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
  // The public names of babel's languages, and of the letters some of them need.
  // Without its file a language stops the report, so these are asked outside; any
  // other such name could be the reader's own. scripts/pack-packages.mjs bundles
  // them and must name the same ones.
  const LANGUAGE=/^(?:(?:acadian|afrikaans|albanian|arabic|austrian|azerbaijani|bahasa|bahasai|bahasam|basque|belarusian|bosnian|brazil|brazilian|breton|bulgarian|canadien|catalan|classicallatin|classiclatin|croatian|czech|danish|dutch|ecclesiasticallatin|ecclesiasticlatin|esperanto|estonian|farsi|finnish|francais|french|french3|frenchb|friulan|galician|georgian|german|germanb|greek|hebrew|hindi|ibycus|icelandic|indon|indonesian|interlingua|irish|italian|japanese|kurmanji|latin|latvian|lithuanian|lsorbian|macedonian|magyar|malay|medievallatin|melayu|meyalu|mongolian|naustrian|ngerman|ngermanb|norsk|northernsami|norwegian|nswissgerman|nynorsk|occitan|piedmontese|polish|portuges|portuguese|romanian|romansh|russianb|samin|scottish|scottishgaelic|serbian|serbianc|slovak|slovene|slovenian|spanish|swedish|swissgerman|thai|turkish|turkmen|ukraineb|usorbian|vietnamese|welsh)\.ldf|(?:lgr|nhe8|t5)enc\.dfu)$/;
  // Font files are asked for without their ending: metric, Type 1, TrueType, OpenType.
  const SUFFIX={3:'.tfm',32:'.pfb',36:'.ttf',47:'.otf'};
  let outside=false;
  // No package has these, whatever the list says, so the list is not fetched for them.
  const hopeless=(format,name)=>/[^\x20-\x7e]/.test(name)||OWN.test(name)||
    (format===CID||format===CMAP)&&!/^(?:Uni|Adobe-|GB|B5|ETen|ETHK|HK|CNS|KSC|EUC|Ext|Add|Identity|H$|V$|9|8|7)/.test(name);
  const optional=name=>!outside&&Boolean(index)&&!Object.hasOwn(index.names,name)&&OPTIONAL.test(name)&&!LANGUAGE.test(name);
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
  // TeX also takes "lipsum.ltd.tex" for "lipsum.ltd".
  const TEX=26,findTeX=name=>find(name)??(name.includes('.')&&!/\.tex$/i.test(name)?find(`${name}.tex`):undefined);
  // XeTeX looks for a font by its name only among files it already has, and never
  // asks. With the small core data, bring such fonts before TeX starts.
  const BY_NAME=/\\(?:set(?:CJK)?(?:main|sans|mono|math)font|set(?:CJK)?familyfont\s*\{[^}]*\}|new(?:CJK)?font(?:family|face)\s*\{?\s*\\\w+\s*\}?|(?:CJK)?fontspec)\s*(?:\[[^\]]*\]\s*)?\{([^}]+)\}/g;
  self.aztexFontsFor=(texts,FS)=>{
    const wanted=new Set(texts.flatMap(text=>[...text.matchAll(BY_NAME)].map(match=>match[1].trim().toLowerCase())).filter(name=>!/\.(?:otf|ttf|ttc)$/.test(name)));
    if(!wanted.size)return false;
    if(index===undefined)try{index=ask(mirror.packages);}catch{index=null;}
    let added=false;
    for(const name of wanted)for(const path of index?.families&&Object.hasOwn(index.families,name)?index.families[name]:[]){
      if(FS.analyzePath(path).exists)continue;const cut=path.lastIndexOf('/'),bytes=find(path.slice(cut+1));if(!bytes)continue;
      path.slice(1,cut).split('/').reduce((above,part)=>{const at=`${above}/${part}`;if(!FS.analyzePath(at).exists)FS.mkdir(at);return at;},'');
      FS.writeFile(path,bytes);added=true;
    }
    return added;
  };
  self.XMLHttpRequest=class extends Native{
    open(method,url,...rest){
      this.answer=undefined;
      const question=rest[0]===false&&method==='GET'&&/^https?:\/\/[^/]*texlive[^/]*\/(\d+)\/([^/?#]+)$/.exec(url);
      if(question){
        const format=Number(question[1]),name=decodeURIComponent(question[2]);
        const never=hopeless(format,name),bytes=never?undefined:format===TEX?findTeX(name):find(Object.hasOwn(SUFFIX,format)&&!name.includes('.')?`${name}${SUFFIX[format]}`:name);
        if(bytes)this.answer={status:200,body:bytes.slice().buffer};
        else if(never||optional(name))this.answer={status:404,body:new ArrayBuffer(0)};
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
