// Measures what a first-time visitor waits for, in a fresh Chrome profile.
// Usage: node scripts/dev/measure-live.mjs <template-index> <runs> [base-url]
// REPEAT=1 also times compiling again; PDF_LIMIT is the longest wait in ms.
// CHROME_FLAGS passes one extra flag, for example to make a host unreachable.
// Every run starts with empty caches; nothing touches the everyday Chrome.
import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const [index='0',runs='3',base='https://www.vocaldive.com/AzTex/']=process.argv.slice(2);
const CHROME='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

async function connect(port){
  for(let attempt=0;attempt<100;attempt++){
    try{
      const pages=await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      const page=pages.find(entry=>entry.type==='page');if(page)return page.webSocketDebuggerUrl;
    }catch{}
    await sleep(100);
  }
  throw new Error('Chrome did not start.');
}
async function measure(run){
  const profile=await fs.mkdtemp(path.join(os.tmpdir(),'aztex-measure-')),port=9400+run;
  // A browser left over from a stopped run would answer here with warm caches.
  if(await fetch(`http://127.0.0.1:${port}/json`).then(()=>true).catch(()=>false))throw new Error(`Port ${port} is in use. Close the earlier test browser first.`);
  const chrome=spawn(CHROME,['--headless=new',`--remote-debugging-port=${port}`,`--user-data-dir=${profile}`,'--no-first-run','--window-size=1600,1000',...(process.env.CHROME_FLAGS?[process.env.CHROME_FLAGS]:[]),'about:blank'],{stdio:'ignore'});
  try{
    const socket=new WebSocket(await connect(port));await new Promise(resolve=>{socket.onopen=resolve;});
    let id=0,bytes=0;const log=[],sessions=[];let blocked=false;const waiting=new Map();
    socket.onmessage=event=>{
      const message=JSON.parse(event.data);
      if(message.id)waiting.get(message.id)?.(message);
      if(message.method==='Runtime.exceptionThrown'||message.method==='Log.entryAdded')log.push(JSON.stringify(message.params.entry?.text||message.params.exceptionDetails?.exception?.description||'').slice(0,200));
      if(message.method==='Target.attachedToTarget'){sessions.push(message.params.sessionId);if(blocked)socket.send(JSON.stringify({id:++id,sessionId:message.params.sessionId,method:'Network.emulateNetworkConditions',params:{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0}}));for(const method of ['Network.enable','Runtime.enable','Runtime.runIfWaitingForDebugger'])socket.send(JSON.stringify({id:++id,sessionId:message.params.sessionId,method}));}
      if(message.method==='Network.loadingFinished')bytes+=message.params.encodedDataLength||0;
    };
    const send=(method,params={})=>new Promise(resolve=>{waiting.set(++id,resolve);socket.send(JSON.stringify({id,method,params}));});
    const run_=async expression=>(await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true})).result?.result?.value;
    const until=async(expression,limit)=>{const start=Date.now();while(Date.now()-start<limit){if(await run_(expression))return Date.now();await sleep(50);}return undefined;};
    await send('Network.enable');await send('Log.enable');await send('Target.setAutoAttach',{autoAttach:true,waitForDebuggerOnStart:true,flatten:true});await send('Page.enable');await send('Runtime.enable');
    await send('Page.addScriptToEvaluateOnNewDocument',{source:"document.addEventListener('aztex-compile-start',()=>{window.__compile=(window.__compile||0)+1;});document.addEventListener('busytex-download-progress',e=>{window.__engine=e.detail.percent;window.__engineAt=window.__engineAt||0;if(e.detail.percent>=100&&!window.__engineAt)window.__engineAt=Date.now();});"});
    const opened=Date.now();await send('Page.navigate',{url:base});
    const usable=await until("document.querySelectorAll('.az-template').length>0",60000);
    const homeBytes=bytes;
    await run_(`document.querySelectorAll('.az-template')[${Number(index)}].click()`);await sleep(100);
    const chose=Date.now();await run_("document.querySelector('.az-start-footer .az-primary').click()");
    const editable=await until("Boolean(document.documentElement.dataset.azEditableMs)",120000);
    const editorBytes=bytes;
    // The first PDF is counted once a page is actually painted, not when TeX exits.
    const painted="[...document.querySelectorAll('.pdfViewer .page canvas, .renderer-page canvas')].some(c=>c.width>0)";
    // A new report compiles by itself; only ask for it if that never happens.
    if(!await until('window.__compile||0',10000))await run_("document.dispatchEvent(new CustomEvent('trigger-compile',{detail:{queue:true}}))");
    const compile=Date.now(),pdf=await until(painted,Number(process.env.PDF_LIMIT||90000));
    const shot=(await send('Page.captureScreenshot',{format:'png'})).result?.data;
    if(shot)await fs.writeFile(path.join(os.tmpdir(),`aztex-measure-${index}-${run}.png`),Buffer.from(shot,'base64'));
    // Compiling again: once unchanged, once after typing, the way writing goes.
    const idle="!/停止編譯|Stop/.test(document.querySelector('.lab-compile-label')?.textContent||'停止編譯')";
    const again=async()=>{
      await until(idle,60000);await sleep(1500);await until(idle,60000);
      const before=await run_('window.__compile'),start=Date.now();
      await run_("document.dispatchEvent(new CustomEvent('trigger-compile'))");
      if(!await until(`window.__compile>${before}`,5000))return null;
      const done=await until(idle,60000);return done?done-start:null;
    };
    let unchanged=null,edited=null;
    if(pdf&&process.env.REPEAT){
      unchanged=await again();
      // Typed as a last paragraph, so the report still compiles.
      const typed=await run_("(()=>{const c=document.querySelector('.cm-content'),view=c?.cmTile?.view||c?.cmView?.view;if(!view)return false;const at=view.state.doc.toString().lastIndexOf('\\\\end{document}');if(at<0)return false;view.dispatch({changes:{from:at,insert:'\\nMeasured text.\\n'}});return true;})()");
      await sleep(300);if(typed)edited=await again();
      if(await run_("/編譯失敗|Compilation failed/.test(document.body.innerText)"))edited='failed';
    }
    // Come back later with no network: the report must still compile.
    let offlineMs=null;
    if(pdf&&process.env.OFFLINE){
      await sleep(3000);await send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
      blocked=true;for(const session of sessions)socket.send(JSON.stringify({id:++id,sessionId:session,method:'Network.emulateNetworkConditions',params:{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0}}));
      const start=Date.now();await run_("window.__compile=0;document.querySelectorAll('.pdfViewer .page canvas, .renderer-page canvas').forEach(c=>c.remove());location.reload()");
      await sleep(1000);await until("document.readyState==='complete'",20000);
      if(!await until('window.__compile||0',15000))await run_("document.dispatchEvent(new CustomEvent('trigger-compile',{detail:{queue:true}}))");
      const done=await until(painted,60000);offlineMs=done?done-start:null;
    }
    const run_final=await run_("window.__compile||0"),screen=await run_("document.body.innerText.slice(0,1500)");if(process.env.DEBUG)console.error(screen.slice(-500),log,await run_('[window.__engine,window.__engineAt,crossOriginIsolated]'));
    socket.close();
    return {template:Number(index),run,homeUsableMs:usable-opened,editableMs:editable?editable-chose:null,firstPdfAfterChoosingMs:pdf?pdf-chose:null,compileToPdfMs:pdf?pdf-compile:null,repeatUnchangedMs:unchanged,repeatEditedMs:edited,...(process.env.OFFLINE?{engineOfflineMs:offlineMs}:{}),homeMB:+(homeBytes/1e6).toFixed(1),editorMB:+(editorBytes/1e6).toFixed(1),compiles:run_final,totalMB:+(bytes/1e6).toFixed(1)};
  }finally{chrome.kill();await sleep(500);await fs.rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:300}).catch(()=>{});}
}
for(let run=1;run<=Number(runs);run++)console.log(JSON.stringify(await measure(run)));
