import {useEffect,useState} from 'react';
import {useTranslation} from 'react-i18next';
import Modal from '../common/Modal';
import {WorkspaceIcon} from './WorkspaceChrome';
import {cloudJSON} from './cloudRuntime';
import {activeLinks,createLink,turnOffLink,type ShareKind,type ShareLink} from './shareLinks';
const KINDS={edit:{name:'Edit link',about:'They sign in with GitHub, then write in this report with you.'},view:{name:'View link',about:'Opens without signing in. They see the PDF and the source, and cannot change anything.'}} as const;
export default function ShareReport({repo,title,owner,prepare,onClose}:{repo:string;title:string;owner:boolean;prepare:()=>Promise<string|void>;onClose:()=>void}){
  const {t}=useTranslation();
  const [links,setLinks]=useState<ShareLink[]>([]),[busy,setBusy]=useState<ShareKind|''>(''),[made,setMade]=useState<{kind:ShareKind;address:string;copied:boolean}>(),[error,setError]=useState('');
  useEffect(()=>{let open=true;void activeLinks(repo).then(list=>{if(open)setLinks(list);}).catch(()=>{});return()=>{open=false;};},[repo]);
  async function share(kind:ShareKind){
    setBusy(kind);setError('');setMade(undefined);
    try{
      // The other person reads from the GitHub backup, so bring it up to date first.
      const link=prepare().then(commit=>createLink(repo,kind,title,commit||undefined));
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
    {owner&&<p className='az-share-note'><strong>{t('Anyone who has the link can use it.')}</strong> {t('A view link keeps this version of the report and its matching PDF. Create a new link to share later changes. Links expire after 1 day; you can turn them off sooner. People who joined with an edit link keep their access.')}</p>}
    {links.length>0&&<section className='az-share-active' aria-label={t('Links in use')}><h3>{t('Links in use')}</h3><ul>{links.map(link=><li key={link.mark}><span>{t(KINDS[link.kind].name)}</span><time>{t('Until {{time}}',{time:new Date(link.expires).toLocaleString(undefined,{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})})}</time><button className='az-button' onClick={()=>void stop(link)}>{t('Turn off')}</button></li>)}</ul></section>}
    <InvitePerson repo={repo} owner={owner}/>
  </div></Modal>;
}

/** Someone whose GitHub name is known, or who already has access. */
function InvitePerson({repo,owner}:{repo:string;owner:boolean}){
  const {t}=useTranslation(),[name,setName]=useState(''),[state,setState]=useState(''),[busy,setBusy]=useState(false),[failed,setFailed]=useState(false),[copied,setCopied]=useState(false);
  const address=`${location.origin}${location.pathname}#report:${repo}`;
  async function invite(){
    const login=name.trim();if(!login||busy)return;
    setBusy(true);setFailed(false);setState(t('Inviting {{login}}…',{login}));
    try{const result=await cloudJSON('/invite',{repo,login});setState(t(result.state==='member'?'{{login}} already has access. Send them the report link.':'Invited {{login}}. They accept it inside Aztex.',{login}));setName('');}
    catch(e){setState(t((e as Error).message||'Could not send the invitation.'));setFailed(true);}finally{setBusy(false);}
  }
  const copy=()=>void navigator.clipboard.writeText(address).then(()=>setCopied(true)).catch(()=>setCopied(false));
  return <section className='az-share-person'>
    {owner&&<form onSubmit={event=>{event.preventDefault();void invite();}}><label>{t('Invite a GitHub user')}<input value={name} autoComplete='off' spellCheck={false} placeholder={t('GitHub username')} disabled={busy} onChange={event=>setName(event.target.value)}/></label><button type='submit' className='az-button' disabled={busy||!name.trim()}>{t('Invite')}</button></form>}
    {state&&<p role='status'>{state} {failed&&<a href={`https://github.com/${repo}/settings/access`} target='_blank' rel='noreferrer'>{t('Invite on GitHub instead')}</a>}</p>}
    <div><span>{t('For people who already have access')}</span><button type='button' className='az-button' onClick={copy}>{copied?<><WorkspaceIcon name='check'/>{t('Copied')}</>:t('Copy report link')}</button></div>
  </section>;
}
