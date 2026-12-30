import {spawnSync} from 'node:child_process';
import JSZip from 'jszip';

/** Publish only immutable, committed Git objects. Never follow working-copy links. */
export async function sourceArchive(root) {
  const result = spawnSync('git', ['archive', '--format=zip', 'HEAD'], {cwd: root, maxBuffer: 256 * 1024 * 1024});
  if (result.status !== 0) throw new Error('Cannot archive committed source. Build from a Git checkout.');
  const zip = await JSZip.loadAsync(result.stdout);
  for (const [name, entry] of Object.entries(zip.files)) {
    const mode = Number(entry.unixPermissions) & 0o170000;
    if (mode === 0o120000 || name.startsWith('dist/') || name.startsWith('public/templates/') || name.startsWith('public/demo/')) zip.remove(name);
  }
  return zip.generateAsync({type: 'nodebuffer', compression: 'DEFLATE'});
}
