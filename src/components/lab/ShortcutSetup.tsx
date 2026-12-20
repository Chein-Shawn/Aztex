import {useState} from 'react';
import {useTranslation} from 'react-i18next';
import {SHORTCUT_SCRIPT} from './shortcutScript';

// The shortest route from a browser tab to the Codex already signed in on this
// Mac. It installs nothing: the ChatGPT app ships both the Codex CLI and a Node
// runtime, so the only missing piece is something listening on localhost that a
// web page is allowed to talk to, and that is the helper this runs.
//
// It goes through Shortcuts rather than a downloaded .command because a
// downloaded file carries macOS's quarantine flag, which is what produced
// "Apple could not verify Start-Aztex.command". A shortcut the reader creates
// is not downloaded, so there is no such warning and no Terminal.
export default function ShortcutSetup(){
  const {t}=useTranslation();
  const [copied,setCopied]=useState(false);
  async function copy(){
    try {
      await navigator.clipboard.writeText(SHORTCUT_SCRIPT);
      setCopied(true);
      setTimeout(()=>setCopied(false),2500);
    } catch {/* The reader can still select the text by hand. */}
  }
  return <details className='az-ai-shortcut'>
    <summary>{t('One-click button for the Codex on this Mac')}</summary>
    <p className='az-fine-print'>{t('Nothing is installed: the ChatGPT app already carries Codex. You make this button once, then it is one click every time.')}</p>
    <ol className='az-fine-print'>
      <li>{t('Open the Shortcuts app, then File ▸ New Shortcut.')}</li>
      <li>{t('Search for "Run Shell Script" and drag it in.')}</li>
      <li>{t('Paste the line below into it.')}</li>
      <li>{t('Name it "Aztex AI", and turn on "Pin in Menu Bar" in the shortcut details.')}</li>
    </ol>
    <pre className='az-ai-script'><code>{SHORTCUT_SCRIPT}</code></pre>
    <button type='button' className='az-button' onClick={()=>void copy()}>{copied?t('Copied'):t('Copy the line')}</button>
    <p className='az-fine-print'>{t('From then on: click Aztex AI in the menu bar and this page opens already connected. The first run asks Shortcuts for permission once.')}</p>
  </details>;
}
