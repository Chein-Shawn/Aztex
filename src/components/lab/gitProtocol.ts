// Pure comparison rules shared by browser implementation and protocol tests.
export type Tree=Record<string,string>;
export const isReportPath=(p:string)=>Boolean(p)&&p.length<=512&&!p.startsWith('/')&&!p.includes('\\')&&!/[\x00-\x1f\x7f]/.test(p)&&!p.split('/').some(s=>!s||s==='.'||s==='..'||s.startsWith('.'))&&!/\.(aux|log|synctex(?:\.gz)?|fls|fdb_latexmk|xdv|toc|bbl|blg)$/i.test(p);
export const changedPaths=(base:Tree,next:Tree)=>Array.from(new Set([...Object.keys(base),...Object.keys(next)])).filter(p=>base[p]!==next[p]).sort();
// Files made in the editor used to get a short random id, so backups hold both kinds.
// A name only has to be safe to use as a file and database name.
export const isStateName=(name:string)=>/^yjs_[0-9A-Za-z_-]{1,64}$/.test(name);
export function remoteChanges(base:Tree,remote:Tree):string[]{return changedPaths(base,remote).filter(isReportPath);}
export function assertReviewFresh(expected:string,actual:string,expectedHead:string,actualHead:string){if(expected!==actual||expectedHead!==actualHead)throw new Error('Versions changed during review. Compare the latest versions first.');}
export const projectId=(repoId:number)=>{if(!Number.isSafeInteger(repoId)||repoId<1||repoId>0xffffffffffff)throw new Error('Invalid repository ID');return `00000000-0000-4000-8000-${repoId.toString(16).padStart(12,'0')}`;};
