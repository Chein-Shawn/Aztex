// Preserve an explicit language choice; migrate the earlier Simplified default.
export function aztexLanguage(stored?:string){return localStorage.getItem('vocaldive-language')||(stored==='zh'?'zh-Hant':stored)||'zh-Hant';}
