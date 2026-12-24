import {useState} from 'react';
import {useTranslation} from 'react-i18next';
import Modal from '../common/Modal';
import DemoClip,{CLIPS,clipText,type Clip} from './DemoClip';

// Describe shipped behavior and measured times. The measurements are in docs/PROGRESS.md.
const numbers=[
  ['0.3 s','until an edit shows in the PDF, in a one-page article'],
  ['1 s','until an edit shows in the PDF, in a 26-page Chinese report'],
  ['0','programs to install'],
];
const icons:Record<Clip,string>={
  live:'M4 5h9M4 9h9M4 13h5M15 12l2.4 5.4L20 12M3 3h18v18H3z',repair:'M14.7 6.3a4 4 0 0 0-5.4 5.1L3.5 17.2V20.5h3.3l5.8-5.8a4 4 0 0 0 5.1-5.4l-2.5 2.5-2.4-.6-.6-2.4z',
  together:'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.3a3.5 3.5 0 0 1 0 6.4M18 14.5c2.2.8 3.5 2.8 3.5 5.5',
  draw:'M3 4h8v6H3zM17.5 20a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M7 10v6.5h7',history:'M3.5 12a8.5 8.5 0 1 0 2.8-6.3L3.5 8M3.5 3.5V8H8M12 7.5V12l3 2',
};
type Mark='yes'|'part'|'no';
const tools=['Aztex','Overleaf Free','VS Code + LaTeX Workshop','MacTeX'];
// Only what Aztex does at least as well as every tool here. Sources are linked below the table.
const rows:[string,[Mark,string][]][]=[
  ['Start writing',[['yes','Open the page, no account'],['part','Browser, with an account'],['no','Install an editor and TeX first'],['no','Install TeX first']]],
  ['Time limit for one compile',[['yes','None, your device does it'],['no','10 seconds'],['yes','None'],['yes','None']]],
  ['Writing together',[['yes','No plan limit'],['part','You and 1 other person'],['part','Needs another extension'],['no','Not included']]],
  ['Older versions',[['yes','Every GitHub backup'],['part','Last 24 hours, and labels'],['part','Set up Git yourself'],['no','Not included']]],
  ['Backup to your own GitHub',[['yes','Automatic and free'],['no','Paid plans'],['part','Set up Git yourself'],['no','Not included']]],
];
const markNames:Record<Mark,string>={yes:'Yes',part:'Partly',no:'No'},signs:Record<Mark,string>={yes:'M4 10.5 8 14.5 16 5.5',part:'M4.5 10h11',no:'M5.5 5.5l9 9M14.5 5.5l-9 9'};
const suits=[
  ['Overleaf','for managed hosting, a mature visual editor and tracked changes on paid plans.'],
  ['VS Code + LaTeX Workshop','for custom tools and very large documents that need more memory than a browser has.'],
  ['MacTeX','for a complete TeX system on a Mac, used with an editor of your choice.'],
];
const out={target:'_blank',rel:'noreferrer'};
function Tour(){
  const {t}=useTranslation(),[clip,setClip]=useState<Clip>('live');
  return <section className='az-tour'>
    <div className='az-tour-list'>{CLIPS.map(name=><button key={name} type='button' aria-pressed={name===clip} onClick={()=>setClip(name)}>
      <svg width='22' height='22' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='1.7' strokeLinecap='round' strokeLinejoin='round' aria-hidden='true'><path d={icons[name]}/></svg>
      <span><strong>{t(clipText[name].title)}</strong><span>{t(clipText[name].text)}</span></span></button>)}</div>
    <DemoClip clip={clip} caption={false}/>
  </section>;
}
export default function AboutAztex(){
  const {t}=useTranslation(),[open,setOpen]=useState(false);
  return <><button className='button' type='button' onClick={()=>setOpen(true)}>{t('About Aztex')}</button>
    <Modal isOpen={open} onClose={()=>setOpen(false)} title={t('About Aztex')} size='wide'>
      <div className='az-about'>
        <div className='az-about-intro'><h2>{t('LaTeX, ready in your browser.')}</h2><p>{t('Edit, compile, collaborate and keep your own history. No TeX installation. No Aztex subscription.')}</p>
          <dl>{numbers.map(([value,what])=><div key={what}><dt>{t(value)}</dt><dd>{t(what)}</dd></div>)}</dl></div>
        <Tour/>
        <h2 id='az-compare'>{t('What you get for free')}</h2>
        <table className='az-compare' aria-labelledby='az-compare'><thead><tr><th scope='col'>{t('Feature')}</th>{tools.map(tool=><th key={tool} scope='col'>{t(tool)}</th>)}</tr></thead>
          <tbody>{rows.map(([feature,cells])=><tr key={feature}><th scope='row'>{t(feature)}</th>{cells.map(([mark,text],index)=><td key={index} data-tool={t(tools[index])} data-mark={mark}>
            <svg width='18' height='18' viewBox='0 0 20 20' fill='none' stroke='currentColor' strokeWidth='2.2' strokeLinecap='round' strokeLinejoin='round' role='img' aria-label={t(markNames[mark])}><path d={signs[mark]}/></svg><span>{t(text)}</span></td>)}</tr>)}</tbody></table>
        <p className='az-about-note'>{t('Overleaf and LaTeX Workshop as described on their own pages on 24 December 2026. Paid Overleaf plans have wider limits. Aztex times were measured in a desktop browser on one Mac and vary with the device and the report.')} <a href='https://www.overleaf.com/user/subscription/plans' {...out}>Overleaf</a> <a href='https://docs.overleaf.com/getting-started/free-and-premium-plans/plan-limits' {...out}>{t('Overleaf limits')}</a> <a href='https://github.com/James-Yu/LaTeX-Workshop/wiki/Install' {...out}>LaTeX Workshop</a> <a href='https://tug.org/mactex/' {...out}>MacTeX</a></p>
        <h2>{t('When another tool suits you better')}</h2>
        <ul className='az-suits'>{suits.map(([tool,why])=><li key={tool}><strong>{t(tool)}</strong> {t(why)}</li>)}</ul>
        <details className='az-about-details'><summary>{t('Good to know')}</summary><p>{t('The first compile downloads about 30 MB of LaTeX files, which stay on your device. Without a GitHub backup, a report exists only in this browser: connect GitHub or download a copy.')}</p></details>
        <details className='az-about-details'><summary>{t('Open source and licenses')}</summary><p>{t('Aztex builds on TeXlyre, an open-source collaborative editor, and is licensed under AGPL-3.0-or-later. Copyright notices are preserved in the source.')}</p>
          <div className='az-about-links'><a href={`${__BASE_PATH__}/source.zip`}>{t('Download corresponding source')}</a><a href='https://github.com/Chein-Shawn/Aztex' {...out}>{t('Project and support')}</a><a href='https://github.com/Chein-Shawn/Aztex/blob/main/LICENSE' {...out}>{t('License')}</a><a href='https://github.com/TeXlyre/texlyre' {...out}>TeXlyre</a></div></details>
      </div>
    </Modal></>;
}
