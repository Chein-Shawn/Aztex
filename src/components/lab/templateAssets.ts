import JSZip from 'jszip';
import {FileStoreService} from '../../services/FileStoreService';
import {downloadTemplate} from './reportProgress';
import {isReportPath} from './gitProtocol';
const tasks=new Map<string,Promise<void>>();
export const templateKey=(id:string)=>`aztex-pending-template:${id}`;
export function ensureTemplateAssets(id:string):Promise<void>{
  const template=localStorage.getItem(templateKey(id));if(!template)return Promise.resolve();
  if(!['article','math-notes','beamer','superconductor'].includes(template))return Promise.reject(new Error('Unknown report template.'));
  if(tasks.has(id))return tasks.get(id)!;
  const publish=(progress:unknown)=>window.dispatchEvent(new CustomEvent('aztex-template-progress',{detail:{id,progress}}));
  const task=(async()=>{
    const archive=await JSZip.loadAsync(await downloadTemplate(`${__BASE_PATH__}/templates/${template}.zip`,publish));
    const manifest=JSON.parse(await archive.file('manifest.json')!.async('string')) as {files:string[]};
    if(manifest.files.length>500)throw new Error('Template has too many files.');
    // Independent store: switching projects cannot redirect background asset writes.
    const store=new FileStoreService();await store.initialize(`yjs:${id}`);
    try{let completed=0;
      for(const path of manifest.files){
        if(!isReportPath(path))throw new Error('Invalid report template entry.');
        if(path!=='main.tex'&&!await store.getFileByPath(`/${path}`)){
          const entry=archive.file(path);if(!entry)throw new Error('Missing template asset.');
          const text=/\.(tex|bib|sty|cls|bst|txt|csv|md)$/i.test(path),content=text?await entry.async('string'):await entry.async('arraybuffer');
          if(path.includes('/'))await store.createDirectoryPath(`/${path}`);
          await store.storeFile({id:crypto.randomUUID(),name:path.split('/').pop()!,path:`/${path}`,type:'file',content,isBinary:!text,lastModified:Date.now()},{showConflictDialog:false});
        }
        publish({stage:'local',completed:++completed,total:manifest.files.length,file:path});
      }
      localStorage.removeItem(templateKey(id));publish({stage:'finish'});
    }finally{await store.cleanup();}
  })().catch(error=>{publish({stage:'error',error:error instanceof Error?error.message:'Could not prepare template assets.'});throw error;}).finally(()=>tasks.delete(id));tasks.set(id,task);return task;
}
