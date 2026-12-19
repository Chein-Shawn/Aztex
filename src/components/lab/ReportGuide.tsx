// VocalDive Lab UI modifications, licensed under AGPL-3.0-or-later.
import { useState } from 'react';
import { t } from '@/i18n';

interface ReportGuideProps {
  onCreate?: () => void;
  onImport?: () => void;
  onShare?: () => void;
  editor?: boolean;
}

export default function ReportGuide({onCreate, onImport, onShare, editor = false}: ReportGuideProps) {
  const [expanded, setExpanded] = useState(!editor);
  return <section className={`lab-guide ${editor ? 'lab-guide-editor' : ''}`} aria-label={t('Report workspace guide')}>
    <div className="lab-guide-heading">
      <div>
        <span className="lab-eyebrow">VOCALDIVE LAB</span>
        <h2>{t(editor ? 'A little help, when you need it.' : 'Your next report starts here.')}</h2>
        {!editor && <p>{t('Open your LaTeX project, invite your group, and write side by side.')}</p>}
      </div>
      <div className="lab-actions">
        {onCreate && <button type="button" className="button primary" onClick={onCreate}>{t('New report')}</button>}
        {onImport && <button type="button" className="button" onClick={onImport}>{t('Import LaTeX ZIP')}</button>}
        {editor && <button type="button" className="button" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>{t(expanded ? 'Hide guide' : 'Show guide')}</button>}
      </div>
    </div>
    {expanded && <div className="lab-guide-grid">
      <div><span className="lab-step">01</span><h3>{t('Write together')}</h3><p>{t('Invite classmates with the share link. Keep the project open while they join; each person keeps a local copy.')}</p>{onShare && <button className="button" type="button" onClick={onShare}>{t('Invite classmates')}</button>}</div>
      <div><span className="lab-step">02</span><h3>{t('Compile on this device')}</h3><p>{t('Click Compile PDF. The first run downloads the engine and packages; later runs reuse the cache. Choose XeLaTeX for Chinese.')}</p></div>
      <div><span className="lab-step">03</span><h3>{t('Keep a Git backup')}</h3><p>{t('Use Git backup to connect a private repository and push a snapshot. Live sync and browser saving are not a remote backup.')}</p></div>
    </div>}
  </section>;
}
