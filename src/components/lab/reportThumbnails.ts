// The first page of each report compiled here, and the start of its text, so the
// home page shows reports by how they look. Kept on this device only.
import {openDB} from 'idb';

interface Saved {id:string;image:Blob;text:string;at:number;}
export interface Thumbnail {image:string;source?:string;}
const NAME='aztex-report-pages',LIMIT=60;
const database=()=>openDB(NAME,1,{upgrade(db){db.createObjectStore('pages',{keyPath:'id'});}});

async function firstPage(pdf:Uint8Array):Promise<Blob|null> {
  const pdfjs=await import('pdfjs-dist');
  if(!pdfjs.GlobalWorkerOptions.workerSrc)pdfjs.GlobalWorkerOptions.workerSrc=new URL('pdfjs-dist/build/pdf.worker.min.mjs',import.meta.url).toString();
  const task=pdfjs.getDocument({data:pdf.slice()});
  try{
    const page=await (await task.promise).getPage(1),natural=page.getViewport({scale:1}),viewport=page.getViewport({scale:Math.min(620/natural.width,820/natural.height)});
    const canvas=document.createElement('canvas');canvas.width=Math.round(viewport.width);canvas.height=Math.round(viewport.height);
    await page.render({canvas,canvasContext:canvas.getContext('2d')!,viewport}).promise;
    return await new Promise(done=>canvas.toBlob(done,'image/jpeg',.82));
  }finally{await task.destroy();}
}
const idle=()=>new Promise<void>(done=>{if('requestIdleCallback' in window)requestIdleCallback(()=>done(),{timeout:8000});else setTimeout(done,1500);});
let newest=0;
async function keep(id:string,pdf:Uint8Array,text:string) {
  const image=await firstPage(pdf);if(!image)return;
  const db=await database();
  try{
    const start=Math.max(0,text.indexOf('\\begin{document}'));
    await db.put('pages',{id,image,text:text.slice(start,start+4000),at:Date.now()} satisfies Saved);
    const all=(await db.getAll('pages') as Saved[]).sort((a,b)=>b.at-a.at);
    for(const old of all.slice(LIMIT))await db.delete('pages',old.id);
  }finally{db.close();}
}
/** Remembers how a report looks. Only the latest of several quick calls does any work. */
export async function rememberPage(id:string,pdf:Uint8Array,text:string):Promise<void> {
  const turn=++newest;await idle();if(turn!==newest||!id)return;
  try{await keep(id,pdf,text);}catch{/* A missing picture is replaced by a plain page. */}
}
/** Fetches the pictures that were never made on this device, one at a time. */
export async function fetchPages(ids:string[],read:(id:string)=>Promise<Uint8Array|null>,wanted:()=>boolean):Promise<boolean> {
  let added=false;
  for(const id of ids){if(!wanted())break;try{const pdf=await read(id);if(pdf){await keep(id,pdf,'');added=true;}}catch{/* Not reachable now; the plain page stays. */}}
  return added;
}
export async function reportPages(ids:string[]):Promise<Map<string,Thumbnail>> {
  const found=new Map<string,Thumbnail>();
  try{
    const db=await database();
    try{for(const id of ids){const saved=await db.get('pages',id) as Saved|undefined;if(saved)found.set(id,{image:URL.createObjectURL(saved.image),source:saved.text?URL.createObjectURL(new Blob([saved.text],{type:'text/plain'})):undefined});}}finally{db.close();}
  }catch{/* Storage is closed: plain pages are shown. */}
  return found;
}
export function releasePages(pages:Map<string,Thumbnail>){for(const page of pages.values()){URL.revokeObjectURL(page.image);if(page.source)URL.revokeObjectURL(page.source);}}
/** On sign-out: only the pictures of local drafts stay. */
export async function forgetPages(keep:string[]=[]):Promise<void> {try{const db=await database();try{for(const id of await db.getAllKeys('pages') as string[])if(!keep.includes(id))await db.delete('pages',id);}finally{db.close();}}catch{/* Nothing was kept. */}}

/** A page with only a title, for a report that was never compiled on this device. */
export function plainPage(title:string):string {
  const text=title.replace(/[<>&"]/g,''),wide=[...text].reduce((sum,letter)=>sum+(letter>'\u2e80'?2:1),0),size=Math.max(20,Math.min(40,Math.round(900/Math.max(wide,1))));
  const lines=[0,1,2,3,4,5,6,7,8,9,10,11,12,13].map(row=>`<rect x="78" y="${290+row*32+(row>5?46:0)}" width="${row===5||row===13?250:464}" height="8" rx="4" fill="#dfe4e1"/>`).join('');
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="620" height="800" viewBox="0 0 620 800"><rect width="620" height="800" fill="#fff"/><text x="310" y="180" text-anchor="middle" font-family="Georgia,'Noto Serif TC','Songti TC',serif" font-size="${size}" fill="#26312d">${text.length>34?`${text.slice(0,33)}…`:text}</text><rect x="250" y="222" width="120" height="7" rx="3" fill="#cdd5d1"/>${lines}</svg>`)}`;
}
