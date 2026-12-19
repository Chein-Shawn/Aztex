// VocalDive Lab cloud service, AGPL-3.0-or-later.
export interface Env {
  AUTH: DurableObjectNamespace;
  REPORTS: DurableObjectNamespace;
  APP_ORIGIN: string;
  API_ORIGIN: string;
  APP_PATH: string;
  GITHUB_APP_ID: string;
  GITHUB_CLIENT_ID: string;
  GITHUB_CLIENT_SECRET: string;
  GITHUB_PRIVATE_KEY: string;
  GITHUB_WEBHOOK_SECRET: string;
  GITHUB_APP_SLUG: string;
  SESSION_KEY: string;
}
export interface Login {
  id: string; login: string; token: string; refresh?: string;
  tokenExpires: number; refreshExpires: number; expires: number;
}
export interface Repo {
  id: number; full_name: string; private: boolean; default_branch: string;
  permissions?: {push?: boolean; admin?: boolean};
}
export interface ReportConfig {
  id: string; repo: Repo; installation: number; head: string | null;
  generation: number; savedGeneration: number; savedAt?: number;
  conflict?: string; error?: string; pendingHead?: string;
}
export interface ReportFile {
  path: string; sha: string; size: number; documentId?: string;
  mimeType?: string; lastModified: number; deleted?: boolean;
}
export const MAX_FILE = 25 * 1024 * 1024;
export const MAX_PROJECT = 100 * 1024 * 1024;
export const MAX_FILES = 500;
export function projectId(repoId: number): string {
  if (!Number.isSafeInteger(repoId) || repoId < 1 || repoId > 0xffffffffffff) throw new Error('Invalid repository ID');
  return `00000000-0000-4000-8000-${repoId.toString(16).padStart(12,'0')}`;
}
export function safePath(value: string): string {
  const p = value.replace(/^\//,'');
  if (!p || p.length > 512 || p.includes('\\') || /[\x00-\x1f\x7f]/.test(p) || p.split('/').some(s=>!s || s==='.' || s==='..' || s.toLowerCase()==='.git') || /^\.(github|vocaldive)(\/|$)/i.test(p)) throw new HttpError(400,'Invalid or reserved file path');
  return p;
}
export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export const json = (body: unknown,status=200,headers?: HeadersInit) => Response.json(body,{status,headers:{'Cache-Control':'no-store',...headers}});
export function bytes64(bytes: Uint8Array): string {
  let s=''; for(let i=0;i<bytes.length;i+=8192) s+=String.fromCharCode(...bytes.subarray(i,i+8192)); return btoa(s);
}
export function unbase64(s:string): Uint8Array { return Uint8Array.from(atob(s.replace(/\s/g,'')),c=>c.charCodeAt(0)); }
export function cookie(request: Request,name: string): string | undefined {
  return request.headers.get('Cookie')?.split(';').map(s=>s.trim()).find(s=>s.startsWith(`${name}=`))?.slice(name.length+1);
}
