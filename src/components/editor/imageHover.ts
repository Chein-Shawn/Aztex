import {t} from '@/i18n';
import type {EditorState,Extension} from '@codemirror/state';
import {hoverTooltip} from '@codemirror/view';
import {fileStoreService} from '../../services/FileStoreService';
import {currentEditorPath} from '../../extensions/codemirror/LinkNavigationExtension';

export interface ImageReference {from:number;to:number;path:string;}
const TYPES:Record<string,string>={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',webp:'image/webp',svg:'image/svg+xml'};
const REACH=2000;

// Options may run over several lines, so look around the pointer, not at one line.
export function imageAt(state:EditorState,pos:number):ImageReference|undefined {
  const start=state.doc.lineAt(Math.max(0,pos-REACH)).from,text=state.sliceDoc(start,Math.min(state.doc.length,pos+REACH));
  for(const match of text.matchAll(/\\includegraphics\*?\s*(?:\[[^\]]*\])?\s*\{([^{}]+)\}/g)){
    const from=start+match.index!,to=from+match[0].length;
    if(pos>=from&&pos<=to)return {from,to,path:match[1].trim()};
  }
  return undefined;
}
const normalise=(path:string)=>{
  const parts:string[]=[];
  for(const part of path.split('/')){if(!part||part==='.')continue;if(part==='..'){if(!parts.length)return undefined;parts.pop();}else parts.push(part);}
  return parts.length?`/${parts.join('/')}`:undefined;
};
// Where LaTeX would look: beside this file, at the top of the report, and in any
// \graphicspath folder, trying the usual endings when none is written.
export function imageCandidates(path:string,currentFile:string,source:string):string[] {
  const folder=currentFile.replace(/[^/]*$/,''),folders=['',...[...source.matchAll(/^[^%\n]*\\graphicspath\s*\{((?:\s*\{[^{}]*\})+)\s*\}/gm)].flatMap(match=>[...match[1].matchAll(/\{([^{}]*)\}/g)].map(entry=>`${entry[1].trim()}/`))];
  const names=/\.[a-z0-9]{2,4}$/i.test(path)?[path]:['.pdf','.png','.jpg','.jpeg','.svg','.eps'].map(ending=>path+ending).concat(path);
  const found=new Set<string>();
  for(const base of new Set([folder,'/']))for(const extra of folders)for(const name of names){const candidate=normalise(`${base}/${extra}${name}`);if(candidate)found.add(candidate);}
  return [...found];
}
async function drawPdf(content:ArrayBuffer):Promise<HTMLCanvasElement> {
  const pdfjs=await import('pdfjs-dist');
  // The PDF preview normally sets this up; it may not have been opened yet.
  if(!pdfjs.GlobalWorkerOptions.workerSrc)pdfjs.GlobalWorkerOptions.workerSrc=new URL('pdfjs-dist/build/pdf.worker.min.mjs',import.meta.url).toString();
  const task=pdfjs.getDocument({data:content.slice(0)});
  try{
    const page=await (await task.promise).getPage(1),natural=page.getViewport({scale:1}),scale=Math.min(720/natural.width,560/natural.height);
    const viewport=page.getViewport({scale}),canvas=document.createElement('canvas');canvas.width=viewport.width;canvas.height=viewport.height;canvas.style.width=`${viewport.width/2}px`;
    await page.render({canvas,canvasContext:canvas.getContext('2d')!,viewport}).promise;return canvas;
  }finally{await task.destroy();}
}
const describe=(bytes:number)=>bytes<1048576?`${Math.max(1,Math.round(bytes/1024))} KB`:`${(bytes/1048576).toFixed(1)} MB`;

type StoredFile=NonNullable<Awaited<ReturnType<typeof fileStoreService.getFileByPath>>>;
export const canPreview=(name:string)=>/\.(png|jpe?g|gif|webp|svg|pdf)$/i.test(name);
/** Draws a stored picture or PDF figure, or says why it cannot be shown. */
export async function drawPreview(file:StoredFile|undefined,name:string):Promise<{dom:HTMLElement;destroy():void}> {
  const dom=document.createElement('div'),caption=document.createElement('div');dom.className='az-image-hover';caption.className='az-image-hover-caption';
  let url:string|undefined;
  const content=file?.content,ending=file?.name.split('.').pop()?.toLowerCase()||'';
  if(!file)caption.textContent=t('{{name}} is not in this report. Upload it or check the file name.',{name});
  else if(!content||typeof content!=='string'&&!content.byteLength)caption.textContent=t('{{name}} is still downloading.',{name:file.name});
  else {
    const bytes=typeof content==='string'?new TextEncoder().encode(content).buffer as ArrayBuffer:content as ArrayBuffer;
    caption.textContent=`${file.name} · ${describe(bytes.byteLength)}`;
    const unavailable=()=>{caption.textContent=t('{{name}} cannot be previewed here. It can still appear in the PDF.',{name:file.name});};
    if(ending==='pdf'){try{dom.append(await drawPdf(bytes));}catch{unavailable();}}
    else if(TYPES[ending]){
      // An <img> never runs scripts, which matters for SVG files from others.
      url=URL.createObjectURL(new Blob([bytes],{type:TYPES[ending]}));const picture=document.createElement('img');picture.alt=file.name;picture.src=url;
      try{await picture.decode();caption.textContent=`${file.name} · ${picture.naturalWidth} × ${picture.naturalHeight} · ${describe(bytes.byteLength)}`;dom.append(picture);}catch{unavailable();}
    }else unavailable();
  }
  dom.append(caption);
  return {dom,destroy(){if(url)URL.revokeObjectURL(url);}};
}

export const imageHover:Extension=hoverTooltip(async(view,pos)=>{
  const image=imageAt(view.state,pos);if(!image)return null;
  let file:StoredFile|undefined;
  for(const path of imageCandidates(image.path,currentEditorPath(view.state),view.state.doc.toString())){const match=await fileStoreService.getFileByPath(path);if(match&&!match.isDeleted){file=match;break;}}
  const preview=await drawPreview(file,image.path);
  return {pos:image.from,end:image.to,above:true,create:()=>preview};
},{hoverTime:250});
