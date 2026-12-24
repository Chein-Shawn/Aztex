// Queue a fresh compile after an edit burst. The editor serializes queued requests.
export function watchAutoCompile(projectId:string|undefined,queue:()=>void,delay:()=>number=()=>1200,initial=true){
  let timer:ReturnType<typeof setTimeout>;
  const schedule=(event?:Event)=>{
    const detail=(event as CustomEvent)?.detail;
    if(detail?.projectId&&detail.projectId!==projectId)return;
    const path=detail?.filePath||detail?.path;
    if(path&&(!/\.(tex|ltx|latex|bib|sty|cls|bst|png|jpe?g|svg|csv)$/i.test(path)||/(^|\/)\./.test(path)))return;
    clearTimeout(timer);timer=setTimeout(queue,delay());
  };
  document.addEventListener('aztex-source-changed',schedule);document.addEventListener('file-saved',schedule);if(initial)schedule();
  return()=>{clearTimeout(timer);document.removeEventListener('aztex-source-changed',schedule);document.removeEventListener('file-saved',schedule);};
}
