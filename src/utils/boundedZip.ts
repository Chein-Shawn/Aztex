import type JSZip from 'jszip';

export const ZIP_TOTAL_LIMIT = 100 * 1024 * 1024;
export const ZIP_FILE_LIMIT = 25 * 1024 * 1024;
export const ZIP_METADATA_LIMIT = 1024 * 1024;
export interface ZipBudget {expanded: number;}

export function validateZip(zip: JSZip, maximumEntries = 10000): void {
  const entries = Object.values(zip.files);
  if (entries.length > maximumEntries) throw new Error('Archive contains too many entries.');
  for (const entry of entries) {
    if ((entry.unsafeOriginalName && entry.unsafeOriginalName !== entry.name) || entry.name.startsWith('/') || entry.name.includes('\\') || /(^|\/)\.\.(\/|$)/.test(entry.name))
      throw new Error('Archive contains an unsafe file path.');
  }
}

/** Counts actual output before retaining it, including metadata parsed before selection. */
export function readBoundedZip(entry: JSZip.JSZipObject, budget: ZipBudget, limit = ZIP_FILE_LIMIT): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    let size = 0, failed = false;
    const chunks: Uint8Array[] = [];
    // JSZip exposes this streaming API but omits it from JSZipObject's declarations.
    const stream = (entry as unknown as {internalStream(type:'uint8array'):{on(name:string,listener:(value:any)=>void):void;pause():void;resume():void}}).internalStream('uint8array');
    stream.on('data', (chunk: Uint8Array) => {
      if (failed) return;
      size += chunk.length;
      budget.expanded += chunk.length;
      if (size > limit || budget.expanded > ZIP_TOTAL_LIMIT) {
        failed = true;
        stream.pause();
        chunks.length = 0;
        reject(new Error('Archive exceeds its expanded file or total size limit.'));
        return;
      }
      chunks.push(chunk);
    });
    stream.on('error', reject);
    stream.on('end', () => {
      if (failed) return;
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) {bytes.set(chunk, offset); offset += chunk.length;}
      resolve(bytes);
    });
    stream.resume();
  });
}
