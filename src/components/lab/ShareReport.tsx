import {useEffect,useState} from 'react';
import {useTranslation} from 'react-i18next';
import Modal from '../common/Modal';
import {WorkspaceIcon} from './WorkspaceChrome';
import {activeLinks,createLink,turnOffLink,type ShareKind,type ShareLink} from './shareLinks';
const KINDS={edit:{name:'Edit link',about:'They sign in with GitHub, then write in this report with you.'},view:{name:'View link',about:'Opens without signing in. They see the PDF and the source, and cannot change anything.'}} as const;
export default function ShareReport({repo,title,owner,prepare,onClose}:{repo:string;title:string;owner:boolean;prepare:()=>Promise<unknown>;onClose:()=>void}){
  const {t}=useTranslation();
  const [links,setLinks]=useState<ShareLink[]>([]),[busy,setBusy]=useState<ShareKind|''>(''),[made,setMade]=useState<{kind:ShareKind;address:string;copied:boolean}>(),[error,setError]=useState('');
  useEffect(()=>{let open=true;void activeLinks(repo).then(list=>{if(open)setLinks(list);}).catch(()=>{});return()=>{open=false;};},[repo]);
  async function share(kind:ShareKind){
    setBusy(kind);setError('');setMade(undefined);
    try{
      // The other person reads from the GitHub backup, so bring it up to date first.
      const link=prepare().catch(()=>{}).then(()=>createLink(repo,kind,title));
      let copied=true;
      // Safari only allows copying that starts within the click itself.
      if(typeof ClipboardItem!=='undefined')await navigator.clipboard.write([new ClipboardItem({'text/plain':link.then(value=>new Blob([value.address],{type:'text/plain'}))})]).catch(()=>{copied=false;});
      else copied=false;
      const value=await link;if(!copied)copied=await navigator.clipboard.writeText(value.address).then(()=>true).catch(()=>false);
      setMade({kind,address:value.address,copied});setLinks(list=>[value,...list]);
    }catch(e){setError((e as Error).message);}finally{setBusy('');}
  }
  async function stop(link:ShareLink){
    setError('');try{await turnOffLink(repo,link.mark);setLinks(list=>list.filter(item=>item.mark!==link.mark));setMade(undefined);}catch(e){setError((e as Error).message);}
  }
  return <Modal isOpen onClose={onClose} title={t('Share this report')} size='medium'><div className='az-share'>
    {owner?<div className='az-share-kinds'>{(['edit','view'] as const).map(kind=><section key={kind}>
      <h3>{t(KINDS[kind].name)}</h3><p>{t(KINDS[kind].about)}</p>
      <button className={`az-button ${kind==='edit'?'az-primary':''}`} disabled={Boolean(busy)} onClick={()=>void share(kind)}>{busy===kind?<><span className='az-spinner'/>{t('Preparing…')}</>:made?.kind===kind&&made.copied?<><WorkspaceIcon name='check'/>{t('Copied')}</>:t('Copy link')}</button>
    </section>)}</div>:<p>{t('Only the person who owns this report can create share links.')}</p>}
    {made&&<label className='az-share-address'>{t(made.copied?'Copied. Paste it to the person you are sharing with.':'Select and copy this link.')}<input readOnly value={made.address} onFocus={event=>event.target.select()}/></label>}
    {error&&<p className='az-error' role='alert'>{t(error)}</p>}
    <p className='az-share-note'><strong>{t('Anyone who has the link can use it.')}</strong> {t('A view link shows the whole report without signing in. Links stop working after 1 day, and you can turn them off sooner. People who joined with an edit link keep their access.')}</p>
    {links.length>0&&<section className='az-share-active' aria-label={t('Links in use')}><h3>{t('Links in use')}</h3><ul>{links.map(link=><li key={link.mark}><span>{t(KINDS[link.kind].name)}</span><time>{t('Until {{time}}',{time:new Date(link.expires).toLocaleString(undefined,{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})})}</time><button className='az-button' onClick={()=>void stop(link)}>{t('Turn off')}</button></li>)}</ul></section>}
  </div></Modal>;
}
