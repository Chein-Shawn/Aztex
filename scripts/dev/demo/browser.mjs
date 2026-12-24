// Drives a separate Chrome with an empty profile and keeps what it shows, frame by frame.
import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
const CHROME='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
export const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
export async function browser({port=9500,width=1280,height=800,scale=2,user='tester',language='zh-TW'}={}){
  if(await fetch(`http://127.0.0.1:${port}/json`).then(()=>true).catch(()=>false))throw new Error(`Port ${port} is in use. Close the earlier test browser first.`);
  const profile=await fs.mkdtemp(path.join(os.tmpdir(),'aztex-demo-'));
  const chrome=spawn(CHROME,['--headless=new',`--remote-debugging-port=${port}`,`--user-data-dir=${profile}`,'--no-first-run','--hide-scrollbars',`--force-device-scale-factor=${scale}`,`--lang=${language}`,`--window-size=${width},${height}`,'about:blank'],{stdio:'ignore'});
  let address;for(let i=0;i<100&&!address;i++){address=(await fetch(`http://127.0.0.1:${port}/json`).then(r=>r.json()).catch(()=>[])).find(p=>p.type==='page')?.webSocketDebuggerUrl;if(!address)await sleep(100);}
  const socket=new WebSocket(address);await new Promise(resolve=>{socket.onopen=resolve;});
  let id=0,film;const waiting=new Map(),errors=[];
  const send=(method,params={})=>new Promise((resolve,reject)=>{waiting.set(++id,m=>m.error?reject(new Error(`${method}: ${m.error.message}`)):resolve(m.result));socket.send(JSON.stringify({id,method,params}));});
  socket.onmessage=({data})=>{const m=JSON.parse(data);
    if(m.id){waiting.get(m.id)?.(m);waiting.delete(m.id);}
    else if(m.method==='Page.screencastFrame'){void send('Page.screencastFrameAck',{sessionId:m.params.sessionId});film?.frames.push({at:m.params.metadata.timestamp*1000,bytes:Buffer.from(m.params.data,'base64')});}
    else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description??m.params.exceptionDetails.text);
  };
  await send('Page.enable');await send('Runtime.enable');await send('DOM.enable');
  // Emulating a dense screen would halve the film; the browser itself has to be dense.
  const {windowId}=await send('Browser.getWindowForTarget'),fit=async()=>{const [w,h]=await run('[innerWidth,innerHeight]'),{bounds}=await send('Browser.getWindowBounds',{windowId});await send('Browser.setWindowBounds',{windowId,bounds:{width:bounds.width+width-w,height:bounds.height+height-h}});};
  await send('Emulation.setLocaleOverride',{locale:'zh-TW'}).catch(()=>{});
  const agent=(await send('Browser.getVersion')).userAgent.replace('Headless','');
  await send('Emulation.setUserAgentOverride',{userAgent:`${agent} AztexUser/${user}`,acceptLanguage:language});
  const run=async expression=>{const {result,exceptionDetails}=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(exceptionDetails)throw new Error(exceptionDetails.exception?.description??exceptionDetails.text);return result.value;};
  const until=async(expression,limit=60000)=>{for(const start=Date.now();Date.now()-start<limit;await sleep(40))if(await run(`Boolean(${expression})`).catch(()=>false))return;await page.shot(path.join(os.tmpdir(),`aztex-demo-stuck-${port}.png`));throw new Error(`Never happened: ${expression}. Errors: ${errors.slice(-3).join(' | ')}`);};
  await fit();
  // Text picks a control the way a reader would; anything else is a selector.
  const find=target=>`(()=>{const seen=e=>{const r=e.getBoundingClientRect();return r.width&&r.height};const t=${JSON.stringify(target)};return t.startsWith('=')?[...document.querySelectorAll('button,a,[role=menuitem],summary,label,h1,h2,h3,option')].filter(seen).find(e=>e.textContent.trim().includes(t.slice(1))||e.getAttribute('aria-label')===t.slice(1)||e.title===t.slice(1)):[...document.querySelectorAll(t)].find(seen)})()`;
  const rect=target=>run(`(e=>{if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}})(${find(target)})`);
  const mouse=(type,x,y,more={})=>send('Input.dispatchMouseEvent',{type,x,y,...more});
  const note=(kind,more={})=>film?.events.push({at:Date.now(),kind,...more});
  const page={send,run,until,find,rect,errors,sleep,
    open:url=>send('Page.navigate',{url}),
    async shot(file){await fs.writeFile(file,Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));},
    async move(x,y,time=450){note('move',{x,y,time});await sleep(time);await mouse('mouseMoved',x,y);},
    async click(target,{time=450,dx=.5,dy=.5,count=1}={}){
      if(typeof target==='string')await page.until(find(target),20000);const r=typeof target==='object'?target:await rect(target),x=r.x+r.width*dx,y=r.y+r.height*dy;
      await page.move(x,y,time);note('click',{x,y});for(let n=1;n<=count;n++){await mouse('mousePressed',x,y,{button:'left',clickCount:n});await mouse('mouseReleased',x,y,{button:'left',clickCount:n});}
    },
    async drag(from,to){await page.move(from.x,from.y,300);await sleep(250);await mouse('mousePressed',from.x,from.y,{button:'left',buttons:1,clickCount:1});note('move',{...to,time:450});for(let step=1;step<=15;step++){await sleep(30);await mouse('mouseMoved',from.x+(to.x-from.x)*step/15,from.y+(to.y-from.y)*step/15,{button:'left',buttons:1});}await sleep(120);await mouse('mouseReleased',to.x,to.y,{button:'left',clickCount:1});},
    async type(text,pause=45){for(const char of text){if(char==='\n')await page.key('Enter');else await send('Input.insertText',{text:char});await sleep(pause*(.6+.8*Math.abs(Math.sin(text.length*7+char.charCodeAt(0)))));}},
    async key(key,modifiers=0,code=key.length===1?`Key${key.toUpperCase()}`:key){const number={Enter:13,End:35,Home:36,Backspace:8,ArrowDown:40,ArrowUp:38,Escape:27,F2:113}[key]??key.toUpperCase().charCodeAt(0);const base={key,code,modifiers,windowsVirtualKeyCode:number};await send('Input.dispatchKeyEvent',{type:key==='Enter'?'keyDown':'rawKeyDown',...base,...(key==='Enter'?{text:'\r'}:{})});await send('Input.dispatchKeyEvent',{type:'keyUp',...base});},
    async files(selector,list){await page.until(`document.querySelector(${JSON.stringify(selector)})`,20000);await sleep(1500);const {result}=await send('Runtime.evaluate',{expression:`document.querySelector(${JSON.stringify(selector)})`});await send('DOM.setFileInputFiles',{objectId:result.objectId,files:list});},
    /** Named moments and places that the cut refers to. */
    async mark(name,target){note('mark',{name,...(target?{rect:await rect(target)}:{})});},
    async film(){film={start:Date.now(),frames:[],events:[]};await send('Page.startScreencast',{format:'jpeg',quality:94,maxWidth:width*scale,maxHeight:height*scale});return film;},
    async cut(folder){await sleep(150);await send('Page.stopScreencast');await fs.rm(folder,{recursive:true,force:true});await fs.mkdir(folder,{recursive:true});
      const frames=[];for(const [index,{at,bytes}]of film.frames.entries()){const file=`${String(index).padStart(5,'0')}.jpg`;await fs.writeFile(path.join(folder,file),bytes);frames.push({at:at-film.start,file});}
      await fs.writeFile(path.join(folder,'film.json'),JSON.stringify({width,height,frames,events:film.events.map(e=>({...e,at:e.at-film.start}))}));film=undefined;return frames.length;},
    async close(){chrome.kill();await sleep(300);await fs.rm(profile,{recursive:true,force:true,maxRetries:5});},
  };
  return page;
}
