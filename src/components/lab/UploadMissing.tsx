// Puts a file the report asks for in the place it is asked for.
import {useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {useFileTree} from '../../hooks/useFileTree';
import {fileStoreService} from '../../services/FileStoreService';
import {isImage} from './reportDoctor';

export default function UploadMissing({name}:{name:string}) {
  const {t}=useTranslation(),{uploadFiles,createDirectory}=useFileTree(),input=useRef<HTMLInputElement>(null);
  const [state,setState]=useState<'idle'|'busy'|'done'|'failed'>('idle');
  const parts=name.split('/'),file=parts.pop()!,ending=file.match(/\.[A-Za-z0-9]+$/)?.[0],folder=parts.length?`/${parts.join('/')}`:'/';
  async function take(chosen?:File) {
    if(!chosen)return;setState('busy');
    try {
      let parent='/';
      for(const part of parts){const next=parent==='/'?`/${part}`:`${parent}/${part}`;if(!await fileStoreService.getFileByPath(next))await createDirectory(part,parent);parent=next;}
      // Saved under the name the report uses, whatever it was called before.
      const title=ending?file:`${file}${chosen.name.match(/\.[A-Za-z0-9]+$/)?.[0]||''}`;
      await uploadFiles([new File([chosen],title,{type:chosen.type,lastModified:Date.now()})],folder);
      const stored=await fileStoreService.getFileByPath(`${folder==='/'?'':folder}/${title}`);
      if(!stored||stored.isDeleted){setState('failed');return;}
      setState('done');
      document.dispatchEvent(new CustomEvent('trigger-compile',{detail:{queue:true}}));
    }catch{setState('failed');}
  }
  return <span className='az-upload-missing' onClick={event=>event.stopPropagation()}>
    <input ref={input} type='file' hidden accept={ending||(isImage(name)?'.png,.jpg,.jpeg,.pdf':undefined)} onChange={event=>{void take(event.target.files?.[0]);event.target.value='';}}/>
    <button type='button' className='button' disabled={state==='busy'||state==='done'} onClick={()=>input.current?.click()}>{t(state==='busy'?'Uploading…':state==='done'?'Uploaded':isImage(name)?'Upload the image':'Upload the file')}</button>
    {state==='failed'&&<span role='alert'>{t('The file could not be saved. Try again.')}</span>}
  </span>;
}
