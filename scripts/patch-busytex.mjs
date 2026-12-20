// Reproducible patch to shipped AGPL BusyTeX; fail on an incompatible upstream update.
import fs from 'node:fs/promises';
const target='public/core/busytex/busytex_pipeline.js';
let source=await fs.readFile(target,'utf8');
if(!source.includes('Aztex incremental pipeline v1')){
  const replace=(before,after)=>{if(!source.includes(before))throw new Error('BusyTeX changed; review the incremental patch before building.');source=source.replace(before,after);};
  replace("            'rerunfilecheck',","            'Package rerunfilecheck Warning:',");
  replace("            'There were undefined references',","            // Persistently missing references do not converge by repeating TeX.");
  replace('        if (exit_code == 0 && bibtex) {',`        const aztexBibSignature = files.filter(f => /\\.bib$/i.test(f.path)).map(f => f.path + ':' + (typeof f.contents === 'string' ? f.contents : new TextDecoder().decode(f.contents))).join('\\n') + '\\n' + this.read_all_text(FS, aux_path).split('\\n').filter(line => /^\\\\(?:citation|bibdata|bibstyle)\\b/.test(line)).join('\\n');
        if (bibtex && this._aztexBibSignature === aztexBibSignature && FS.analyzePath(bbl_path).exists) bibtex = false;
        if (exit_code == 0 && bibtex) {`);
  replace('        const makeindex_enabled =',`        if (exit_code === 0 && aztexBibSignature.length < 4 * 1024 * 1024) this._aztexBibSignature = aztexBibSignature;
        const makeindex_enabled =`);
  replace('            if (rerun_enabled) {','            if (rerun_enabled && (bibtex || makeindex_active || this._needs_rerun(last_log))) {');
  source+='\n'+await fs.readFile('src/extensions/texlyre-busytex/incremental-pipeline.js','utf8');
  await fs.writeFile(target,source);
}
console.log('BusyTeX incremental pipeline ready.');
