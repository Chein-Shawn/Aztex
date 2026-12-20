import {useState} from 'react';
import {useTranslation} from 'react-i18next';
import Modal from '../common/Modal';

export default function AboutAztex(){
  const {t}=useTranslation();const [open,setOpen]=useState(false);
  return <><button className='button' type='button' onClick={()=>setOpen(true)}>{t('About Aztex')}</button>
    <Modal isOpen={open} onClose={()=>setOpen(false)} title={t('About Aztex')} size='wide'>
      <p>{t('Aztex is based on the open-source project')} <a href='https://github.com/TeXlyre/texlyre' target='_blank' rel='noreferrer'>TeXlyre</a>{t(', modified for collaborative LaTeX reports. The modified application is licensed under AGPL-3.0-or-later.')}</p>
      <p>{t('Upstream copyright and license notices are preserved in the corresponding source.')}</p>
      <h3>{t('Choose a workflow')}</h3>
      <p>{t('Aztex prioritizes browser editing, your own GitHub backup and user-connected AI. Full TeX installations remain better for large projects and external build tools.')}</p>
      <div className='az-comparison-scroll'><table className='az-comparison'><thead><tr>{['Tool','Compilation','Collaboration and backup','AI and diagrams','Limitations'].map(key=><th key={key}>{t(key)}</th>)}</tr></thead><tbody>
        <tr><th>Aztex</th><td>{t('Browser WebAssembly; no hosted compile-minute quota. Device memory and supported packages still limit projects.')}</td><td>{t('Live Yjs / WebRTC; private GitHub snapshots with version review. Connect GitHub when you need backup or collaboration.')}</td><td>{t('Connect your own AI service; review edits. Embedded draw.io source and PNG.')}</td><td>{t('New visual mode renders selected LaTeX structures. Cold engine downloads can be large; direct peer connections can fail on restricted networks. No speed guarantee.')}</td></tr>
        <tr><th>Overleaf</th><td>{t('Hosted TeX; compile time and collaborator limits vary by plan.')}</td><td>{t('Managed real-time collaboration. Git / GitHub integrations depend on plan.')}</td><td>{t('Visual editor and AI add-ons; availability and quotas depend on plan.')}</td><td>{t('Convenient setup and mature visual editing; relies on hosted service. Export projects regularly.')}</td></tr>
        <tr><th>LaTeX Workshop + TeX</th><td>{t('Native local tools and configurable recipes; usually preferable for demanding builds.')}</td><td>{t('Local files and Git; live collaboration requires additional tools.')}</td><td>{t('VS Code AI extensions and external drawing tools can be added.')}</td><td>{t('Requires VS Code, a TeX distribution and local setup. Not a mobile browser workspace.')}</td></tr>
        <tr><th>MacTeX</th><td>{t('A full macOS TeX distribution, rather than a hosted editor. Supports native build tools.')}</td><td>{t('Files remain on your disk; collaboration, Git and AI come from your chosen editor.')}</td><td>{t('Choose separate editing, drawing and AI tools.')}</td><td>{t('Large installation, macOS only. Broad package support and offline use after setup.')}</td></tr>
      </tbody></table></div>
      <p>{t('Aztex code is open source and has no application subscription. GitHub, hosting and AI providers have their own quotas and terms. Local browser data can be lost when site storage is cleared; a private repository or downloaded archive is still needed for backup.')}</p>
      <p>{t('Reports do not enter the public Aztex repository. Git backup includes source, assets, project metadata and Yjs recovery checkpoints, never AI login credentials. AI receives only the source and logs you choose to send.')}</p>
      <p className='az-fine-print'>{t('Comparison reviewed on 2026-12-20; prices, quotas and availability may change. Measured performance and external account validation are reported separately from feature availability.')}</p>
      <div className='lab-actions'><a href='https://www.overleaf.com/user/subscription/plans' target='_blank' rel='noreferrer'>Overleaf</a><a href='https://github.com/James-Yu/LaTeX-Workshop/wiki/Compile' target='_blank' rel='noreferrer'>LaTeX Workshop</a><a href='https://tug.org/mactex/' target='_blank' rel='noreferrer'>MacTeX</a></div>
      <div className='lab-actions'>
        <a href={`${__BASE_PATH__}/source.zip`}>{t('Download corresponding source')}</a>
        <a href='https://github.com/Chein-Shawn/Aztex' target='_blank' rel='noreferrer'>{t('Project and support')}</a>
        <a href='https://github.com/Chein-Shawn/Aztex/blob/main/LICENSE' target='_blank' rel='noreferrer'>{t('License')}</a>
        <a href='https://texlyre.org/docs/intro' target='_blank' rel='noreferrer'>{t('Upstream documentation')}</a>
      </div>
    </Modal></>;
}
