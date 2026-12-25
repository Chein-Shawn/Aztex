import {t} from '@/i18n';
import {useEffect,useRef,useState} from 'react';
import Modal from '../common/Modal';
import {notificationService} from '../../services/NotificationService';
import {fileStoreService} from '../../services/FileStoreService';
const EMPTY='<mxfile><diagram name="Diagram"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>';
const decode=(value:unknown)=>typeof value==='string'?value:value instanceof ArrayBuffer?new TextDecoder().decode(value):'';
// Loaded only when a diagram is being saved: it brings a font with it.
const vector=()=>import('../../utils/vectorFigure');
export default function DiagramEditor({projectId,onInsert,onClose}:{projectId:string;onInsert:(path:string)=>void;onClose:()=>void}){
  const frame=useRef<HTMLIFrameElement>(null),pending=useRef(false),xml=useRef(EMPTY),baseline=useRef(''),unsupported=useRef('');
  const [ready,setReady]=useState(false),[error,setError]=useState(''),[files,setFiles]=useState<string[]>([]),[path,setPath]=useState(`figures/diagram-${Date.now()}.drawio`),[busy,setBusy]=useState(false);
  const send=(value:unknown)=>frame.current?.contentWindow?.postMessage(JSON.stringify(value),location.origin);
  useEffect(()=>{void fileStoreService.getAllFiles(false,false,false).then(items=>setFiles(items.filter(f=>/\.drawio$/i.test(f.path)).map(f=>f.path.replace(/^\//,''))));},[]);
  function assertSameReport(){if(fileStoreService.getCurrentProjectId()!==projectId)throw new Error(t("The workspace changed. Return to the original report and retry."));}
  async function saveFigure(content:Uint8Array,extension:'pdf'|'png'){
    assertSameReport();
    const current=await fileStoreService.getFileByPath('/'+path);
    if(decode(current?.content)!==baseline.current)throw new Error(t("The diagram changed elsewhere. Close and reopen it to avoid overwriting changes."));
    const imagePath=path.replace(/\.drawio$/i,'.'+extension),image=await fileStoreService.getFileByPath('/'+imagePath);
    await fileStoreService.createDirectoryPath('/'+path);
    await fileStoreService.storeFile({id:current?.id||crypto.randomUUID(),name:path.split('/').pop()!,path:'/'+path,type:'file',content:new TextEncoder().encode(xml.current).buffer,isBinary:true,lastModified:Date.now()},{showConflictDialog:false});
    await fileStoreService.storeFile({id:image?.id||crypto.randomUUID(),name:imagePath.split('/').pop()!,path:'/'+imagePath,type:'file',content:content.buffer as ArrayBuffer,isBinary:true,lastModified:Date.now()},{showConflictDialog:false});
    onInsert(imagePath);onClose();
  }
  async function saveVector(data:string){
    if(!/^data:image\/svg\+xml;base64,/.test(data)||data.length>36*1048576)throw new Error(t("The diagram export has an unsupported format or size."));
    const svg=new TextDecoder().decode(Uint8Array.from(atob(data.slice(data.indexOf(',')+1)),c=>c.charCodeAt(0)));
    const {vectorPdf,UnsupportedDrawing}=await vector();
    let pdf:Uint8Array;
    try{pdf=await vectorPdf(svg);}
    catch(e){
      if(!(e instanceof UnsupportedDrawing))throw e;
      // Keep the drawing usable, and say what could not stay a vector.
      unsupported.current=e.message;pending.current=true;send({action:'export',format:'png',xml:xml.current,scale:4,border:12});return;
    }
    await saveFigure(pdf,'pdf');
  }
  async function saveImage(data:string){
    if(!/^data:image\/png;base64,/.test(data)||data.length>36*1048576)throw new Error(t("The diagram export has an unsupported format or size."));
    const png=Uint8Array.from(atob(data.split(',')[1]),c=>c.charCodeAt(0));
    if(png[0]!==137||png[1]!==80||png[2]!==78||png[3]!==71)throw new Error(t("Invalid PNG diagram."));
    await saveFigure(png,'png');
    notificationService.showInfo(t('Inserted as a high-resolution image, because this could not be kept as a vector: {{what}}',{what:unsupported.current.slice(0,80)}),{duration:12000});
  }
  useEffect(()=>{
    const receive=(event:MessageEvent)=>{
      if(event.source!==frame.current?.contentWindow||event.origin!==location.origin||typeof event.data!=='string'||event.data.length>37*1048576)return;
      try{const value=JSON.parse(event.data);
        if(value.event==='init'){setReady(true);send({action:'load',xml:xml.current,autosave:0});void vector().then(m=>m.prepareVectorPdf()).catch(()=>{});}
        if(value.error){setError(t("The drawing tool could not complete the operation. Please retry."));setBusy(false);pending.current=false;}
        if(value.event==='export'&&pending.current){
          if(value.format==='xml'){const source=value.xml||value.data;if(typeof source!=='string'||source.length>5*1048576||!source.includes('<mxfile'))throw new Error(t("Invalid diagram source."));xml.current=source;send({action:'export',format:'svg',xml:source,border:12,embedImages:true});}
          else if(value.format==='svg'){pending.current=false;void saveVector(value.data).catch(e=>{setError(e.message);setBusy(false);});}
          else if(value.format==='png'){pending.current=false;void saveImage(value.data).catch(e=>{setError(e.message);setBusy(false);});}
        }
      }catch(e){setError((e as Error).message);setBusy(false);pending.current=false;}
    };
    window.addEventListener('message',receive);return()=>window.removeEventListener('message',receive);
  },[path,projectId]);
  async function choose(value:string){if(!value)return;setError('');const file=await fileStoreService.getFileByPath('/'+value);xml.current=decode(file?.content)||EMPTY;baseline.current=file?xml.current:'';setPath(value);send({action:'load',xml:xml.current,autosave:0});}
  useEffect(()=>{if(!busy)return;const timer=setTimeout(()=>{pending.current=false;setBusy(false);setError(t("Diagram export did not finish. Retry or download the source diagram."));},90000);return()=>clearTimeout(timer);},[busy]);
  return <Modal isOpen onClose={()=>{if(!busy)onClose();}} title={t("draw.io diagram")} size='wide' closeOnClickOutside={false}>
    <div className='az-diagram-actions'><select aria-label={t("Open an existing diagram")} value='' disabled={busy} onChange={e=>void choose(e.target.value)}><option value=''>{t("New diagram / open existing")}</option>{files.map(p=><option key={p} value={p}>{p}</option>)}</select><button className='az-button az-primary' disabled={!ready||busy} onClick={()=>{setBusy(true);pending.current=true;setError('');send({action:'export',format:'xml'});}}>{busy?t("Saving…"):t("Save diagram and insert")}</button></div>
    <p className='az-fine-print'>{t('The diagram and a vector PDF of it are saved with the report: it stays sharp at any size and can be edited later.')}</p>{error&&<p role='alert'>{error}</p>}
    <iframe ref={frame} title={t("draw.io diagram editor")} className='az-diagram-frame' src={`${__BASE_PATH__}/core/drawio-embed/light/app.html?embed=1&proto=json&spin=1&stealth=1&db=0&od=0&gapi=0&gh=0&noSaveBtn=1&noExitBtn=1&saveAndExit=0&lang=zh-tw`}/>
  </Modal>;
}
