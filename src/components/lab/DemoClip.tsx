// Short silent films of Aztex at work, made from an example report (scripts/dev/demo).
import {useEffect,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import '../../styles/waiting.css';

export const CLIPS=['live','repair','together','draw','history'] as const;
export type Clip=typeof CLIPS[number];
export const clipText:Record<Clip,{title:string;text:string}>={
  live:{title:'See the PDF while you write',text:'Pause typing and the page updates. Downloads are always fully compiled.'},
  repair:{title:'Fix every problem at once',text:'Suggestions are tried on a copy first, and every change says why.'},
  together:{title:'Write together',text:'See each other’s text cursor live. Share a link to edit, or one only to read.'},
  draw:{title:'Draw without leaving',text:'Edit draw.io diagrams in the report, and switch between visual editing and source.'},
  history:{title:'Go back to any version',text:'Backups go to your own private GitHub repository. Restoring keeps the later versions.'},
};
// Motion and downloads that nobody asked for are left out; the still picture remains.
const still=()=>typeof matchMedia!=='function'||matchMedia('(prefers-reduced-motion: reduce)').matches||Boolean((navigator as {connection?:{saveData?:boolean}}).connection?.saveData);

/** Plays one clip again and again, or all of them in turn when none is given. */
export default function DemoClip({clip,caption=true}:{clip?:Clip;caption?:boolean}){
  const {t,i18n}=useTranslation(),[own,setOwn]=useState<Clip>('live'),[playing,setPlaying]=useState(()=>!still()),[missing,setMissing]=useState(false);
  const video=useRef<HTMLVideoElement>(null),shown=clip||own,base=`${__BASE_PATH__}/demo/${shown}-${/^zh/i.test(i18n?.language||'')?'zh':'en'}`;
  useEffect(()=>{
    const film=video.current;if(!film)return;
    if(playing)void film.play()?.catch(()=>setPlaying(false));else film.pause();
  },[playing,base]);
  if(missing)return null;
  return <figure className='az-demo'>
    <div className='az-demo-film'>
      <video key={base} ref={video} poster={`${base}.webp`} src={`${base}.mp4`} muted playsInline preload='none' loop={Boolean(clip)} aria-label={t(clipText[shown].title)}
        onEnded={()=>setOwn(CLIPS[(CLIPS.indexOf(shown)+1)%CLIPS.length])} onError={()=>setMissing(true)}/>
      <button type='button' className='az-demo-toggle' aria-label={t(playing?'Pause the clip':'Play the clip')} title={t(playing?'Pause the clip':'Play the clip')} onClick={()=>setPlaying(!playing)}>
        <svg width='14' height='14' viewBox='0 0 14 14' fill='currentColor' aria-hidden='true'>{playing?<path d='M3 2h3v10H3zM8 2h3v10H8z'/>:<path d='M3 1.5 12 7l-9 5.5z'/>}</svg>
      </button>
    </div>
    {caption&&<figcaption><strong>{t(clipText[shown].title)}</strong><span>{t(clipText[shown].text)}</span></figcaption>}
    {!clip&&<div className='az-demo-dots' role='group' aria-label={t('What Aztex can do')}>{CLIPS.map(name=><button key={name} type='button' aria-label={t(clipText[name].title)} aria-current={name===shown||undefined} onClick={()=>setOwn(name)}/>)}</div>}
  </figure>;
}
