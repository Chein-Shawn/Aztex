// VocalDive Lab additions, AGPL-3.0-or-later.
import {useEffect,useState} from 'react';
import {t} from '@/i18n';
import Modal from '../common/Modal';
import SettingsModal from '../settings/SettingsModal';
import {compileResultService, type CompileOutcome} from '../../services/CompileResultService';

export default function LocalAIHelp() {
  const [open,setOpen]=useState(false);
  const [settings,setSettings]=useState(false);
  const [outcome,setOutcome]=useState<CompileOutcome|null>(null);
  const [message,setMessage]=useState('');
  useEffect(()=>compileResultService.subscribe(setOutcome),[]);
  async function copyBrief() {
    try {
      await navigator.clipboard.writeText(`Help me repair this LaTeX report. Preserve scientific content and existing collaborators' edits. Explain the proposed changes before applying them.\n\n${outcome ? `Compiler status: ${outcome.status}\n${outcome.log}` : 'Describe your requested changes here.'}`);
      setMessage(t('Repair brief copied. Paste it into your own AI tool.'));
    } catch {setMessage(t('Clipboard access failed. Copy the compiler log manually.'));}
  }
  return <>
    <button className='button' type='button' onClick={()=>setOpen(true)}>{t('Local AI tools')}</button>
    <Modal isOpen={open} onClose={()=>setOpen(false)} title={t('Use your own AI tools')} size='large'>
      <div className='ui-stack' data-gap='md'>
        <p>{t('Your AI account is not connected automatically. This website cannot read login credentials from Codex or Claude.')}</p>
        <h3>{t('Use an official app with your local project')}</h3>
        <p>{t('Link a local project folder in the file explorer. Open that folder in Codex or Claude Code, review changes there, then return here to import disk changes. Compilation can stay in your browser.')}</p>
        <p>{t('Subscription access and limits depend on the provider. Never paste login tokens or API keys into a report, and do not assume a third-party adapter uses your monthly plan.')}</p>
        <h3>{t('Experimental in-editor agents')}</h3>
        <p>{t('The inherited ACP integration requires a separately installed local bridge such as Chelys. Configure and verify its authentication first. Supported edit requests can show a diff for approval. No agent is enabled by default.')}</p>
        <div className='ui-actions'>
          <button className='button primary' type='button' onClick={()=>void copyBrief()}>{t('Copy repair brief')}</button>
          <button className='button' type='button' onClick={()=>{setOpen(false);setSettings(true);}}>{t('Advanced agent settings')}</button>
        </div>
        {message && <p role='status'>{message}</p>}
      </div>
    </Modal>
    {settings && <SettingsModal isOpen onClose={()=>setSettings(false)} initialCategory={t('External Tools')} initialSubcategory={t('Agents')} />}
  </>;
}
