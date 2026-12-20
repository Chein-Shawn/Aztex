import {useState} from 'react';
import {useTranslation} from 'react-i18next';
import Modal from '../common/Modal';

// Describe shipped behavior. Account-specific quotas stay on the providers' pages.
const benefits=[
  ['Start without an account','Upload a report or choose a template. Edit immediately; connect GitHub when you want backup or collaboration.'],
  ['Compile on your device','Make PDFs in your browser, with auto-compile and automatic engine selection. No server compile queue.'],
  ['Keep control of your reports','Private GitHub repositories hold your source, figures and version history. Download a copy whenever you need it.'],
  ['Write with your group','See shared text and cursors live. Git backups record versions; separate edits merge automatically.'],
  ['Review before AI changes anything','Understand compiler errors, fix common mistakes without an account, or connect your own AI. Review the diff, apply and recompile.'],
  ['Write and draw in one workspace','Switch between visual editing and LaTeX source. Insert equations, tables and figures, and edit draw.io diagrams inside Aztex.'],
];
const rows=[
  ['Getting started','Open in a browser; no login to edit','Account required','Install VS Code and TeX','Install a macOS TeX distribution'],
  ['Compilation limits','Uses your device; no hosted compile-minute quota','Compile timeout depends on plan','Uses your computer','Uses your Mac'],
  ['Live collaboration','Shared text and cursors; GitHub access controls','Built in; collaborator count depends on plan','Add a collaboration extension','Depends on your editor'],
  ['AI debugging','Error explanations, rule fixes and your own AI; review changes','Built-in AI allowance depends on plan','Add your preferred AI extension','Depends on your editor'],
  ['Git backup and history','Private GitHub backups, author history, restore and copy','Git and GitHub features depend on plan','Use Git with local files','Use Git with local files'],
  ['Editing modes','Visual preview and exact LaTeX source','Visual Editor and source editor','Source editor with PDF preview','Depends on your editor'],
  ['Drawing','Embedded draw.io; editable diagram and image','Upload figures or write TikZ','External tools or extensions','External tools or TikZ'],
  ['Compilation speed','Runs on your device; caches downloaded TeX assets','Hosted servers','Native TeX and configurable build recipes','Native TeX'],
  ['Installation and storage','No TeX installer; browser downloads and caches engines','No TeX installer','VS Code, extension and TeX distribution','Full TeX distribution on disk'],
  ['If the website closes','Exported files and GitHub history remain yours','Export a project to keep an independent copy','Local files remain on disk','Local files remain on disk'],
  ['Cost','No Aztex subscription; your services keep their own quotas','Free and paid plans','Free extension; AI service may cost extra','Free distribution'],
  ['Open source','AGPL; corresponding source available','Community Edition available','MIT extension','Open-source TeX tools; individual licenses'],
  ['Data and access','Browser compilation; private GitHub backup; AI sent only when requested','Project compilation on the hosting service','Local compilation; extensions have their own access','Local compilation; your editor manages sharing'],
];
export default function AboutAztex(){
  const {t}=useTranslation(),[open,setOpen]=useState(false);
  return <><button className='button' type='button' onClick={()=>setOpen(true)}>{t('About Aztex')}</button>
    <Modal isOpen={open} onClose={()=>setOpen(false)} title={t('About Aztex')} size='wide'>
      <article className='az-about'>
        <div className='az-about-intro'><span className='az-about-kicker'>Aztex</span><h2>{t('LaTeX, ready in your browser.')}</h2><p>{t('Edit, compile, collaborate and keep your own history. No TeX installation. No Aztex subscription.')}</p></div>
        <div className='az-benefit-grid'>{benefits.map(([title,body])=><section key={title}><h3>{t(title)}</h3><p>{t(body)}</p></section>)}</div>
        <h2>{t('Compare your workflow')}</h2>
        <div className='az-comparison-scroll' tabIndex={0} role='region' aria-label={t('LaTeX tool comparison')}><table className='az-comparison'><caption>{t('Aztex combines browser editing, live collaboration, AI review and your own Git history in one workspace.')}</caption><thead><tr><th scope='col'>{t('Feature')}</th><th scope='col'>Aztex</th><th scope='col'>Overleaf</th><th scope='col'>LaTeX Workshop</th><th scope='col'>MacTeX</th></tr></thead><tbody>{rows.map(([feature,...values])=><tr key={feature}><th scope='row'>{t(feature)}</th>{values.map((value,i)=><td key={i}>{t(value)}</td>)}</tr>)}</tbody></table></div>
        <details className='az-about-details'><summary>{t('Which projects suit each tool?')}</summary><p>{t('Aztex brings report writing, sharing and version review to the browser. For custom executables or large builds that exceed browser memory, LaTeX Workshop with native TeX gives more control. Overleaf provides managed hosting and a mature visual editor. MacTeX supplies the TeX tools used by a Mac editor.')}</p><p>{t('First compilation downloads engine and package data. Later runs reuse the cache; speed depends on your device and report. Browser drafts need a GitHub backup or downloaded copy before you clear site data.')}</p></details>
        <div className='az-about-links'><span>{t('Compare official features:')}</span><a href='https://www.overleaf.com/user/subscription/plans' target='_blank' rel='noreferrer'>Overleaf</a><a href='https://github.com/James-Yu/LaTeX-Workshop' target='_blank' rel='noreferrer'>LaTeX Workshop</a><a href='https://tug.org/mactex/' target='_blank' rel='noreferrer'>MacTeX</a></div>
        <details className='az-about-details'><summary>{t('Open source and licenses')}</summary><p>{t('Aztex builds on TeXlyre, an open-source collaborative editor, and is licensed under AGPL-3.0-or-later. Copyright notices are preserved in the source.')}</p><div className='az-about-links'><a href={`${__BASE_PATH__}/source.zip`}>{t('Download corresponding source')}</a><a href='https://github.com/Chein-Shawn/Aztex' target='_blank' rel='noreferrer'>{t('Project and support')}</a><a href='https://github.com/Chein-Shawn/Aztex/blob/main/LICENSE' target='_blank' rel='noreferrer'>{t('License')}</a><a href='https://github.com/TeXlyre/texlyre' target='_blank' rel='noreferrer'>TeXlyre</a></div></details>
      </article>
    </Modal></>;
}
