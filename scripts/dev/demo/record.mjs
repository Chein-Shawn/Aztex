// Films real Aztex doing real work on a made-up report, for the clips in the app.
// Usage: OWNER=ada [UI_LANGUAGE=en] node scripts/dev/mock-github.mjs 4191 &
//        node scripts/dev/demo/record.mjs <clip> <zh|en> <folder>
import path from 'node:path';
import fs from 'node:fs/promises';
import {browser,sleep} from './browser.mjs';
const [clip,lang='zh',out='film']=process.argv.slice(2),zh=lang==='zh',home=process.env.BASE||'http://localhost:4191/AzTex/';
const report=path.join(import.meta.dirname,'report'),say=(chinese,english)=>`=${zh?chinese:english}`;
const VIEW="(c=>c.cmTile?.view||c.cmView.view)(document.querySelector('.cm-content'))",BADGE="document.querySelector('.az-live-badge')?.textContent||''";
const ports={live:9600,repair:9610,together:9620,draw:9630,history:9640},port=ports[clip]+(zh?0:5);
const open=async(user,at,size={})=>browser({port:at,user,language:zh?'zh-TW':'en-US',width:1280,height:800,...size});
async function start(page,change){
  await page.open(home);await page.until("document.querySelectorAll('.az-paper .az-primary').length>1");
  const folder=await fs.mkdtemp(path.join('/tmp','aztex-report-'));
  for(const name of ['main.tex','refs.bib','peak.png'])await fs.copyFile(path.join(report,name),path.join(folder,name));
  if(change)await fs.writeFile(path.join(folder,'main.tex'),change(await fs.readFile(path.join(report,'main.tex'),'utf8')));
  await page.files('input[type=file]',['main.tex','refs.bib','peak.png'].map(name=>path.join(folder,name)));
  await page.until("document.querySelector('.cm-content')",40000);await fs.rm(folder,{recursive:true});
}
const ready=async(page,rest=1500)=>{await page.until(`/完整編譯|Full compile|Fully|Complete/i.test(${BADGE})`,70000);await sleep(rest);await page.run("document.querySelectorAll('.toast button,[class*=notification] button').forEach(b=>b.click())");await sleep(300);};
/** Puts the caret after some text, by clicking there like a writer. */
async function caret(page,after){
  const at=await page.run(`(()=>{const v=${VIEW},i=v.state.doc.toString().indexOf(${JSON.stringify(after)})+${after.length},c=v.coordsAtPos(i);return {x:c.left,y:(c.top+c.bottom)/2}})()`);
  await page.move(at.x,at.y,350);await page.mark('caret');
  await page.run(`(()=>{const v=${VIEW};v.focus();v.dispatch({selection:{anchor:v.state.doc.toString().indexOf(${JSON.stringify(after)})+${after.length}}})})()`);
}
const scenes={
  async live(page){
    await start(page);await ready(page,3500);await page.film();await sleep(400);
    await caret(page,'compare it with theory.');await page.mark('a');
    await page.type(' Air and water behave very differently.',38);await sleep(1100);
    await caret(page,'Figure~\\ref{fig:peak} shows');await page.mark('b');
    await page.type(' clearly',45);await sleep(1300);await page.mark('end');
  },
  async repair(page){
    await start(page,text=>text.replace('cite{taylor}','cite{tayler}').replace(',booktabs',''));
    await page.until("/編譯完成|錯誤|compiled|error/i.test(document.body.innerText)",60000);await sleep(5000);
    await page.film();await sleep(300);await page.click(say('查看錯誤','Show the errors'),{time:500});await page.until("document.body.innerText.match(/一鍵除錯|Fix all problems/)");await sleep(1100);await page.mark('a');
    await page.click(say('一鍵除錯','Fix all problems'));await page.until("document.querySelector('.az-repair-result')",30000);await sleep(400);await page.mark('b');await sleep(1500);
    await page.click(say('套用並重新編譯','Apply and recompile'));await page.mark('c');await sleep(1000);
    await page.until("!document.querySelector('.lab-compile-label')?.textContent.match(/停止|Stop/)",20000);await sleep(1500);
    await page.click(say('PDF 預覽','PDF preview')).catch(()=>{});await sleep(1500);await page.mark('end');
  },
  async draw(page){
    await start(page);await ready(page,2500);await caret(page,'\\cos(\\omega t).\n\\end{equation}');
    await page.film();await sleep(200);await page.click(say('插入','Insert'));await sleep(500);await page.click(say('繪圖','Diagram'));
    await page.until("document.querySelector('.az-diagram-frame')",10000);await sleep(3500);await page.mark('a');
    const f=await page.rect('.az-diagram-frame'),mid=f.x+f.width/2,y=f.y+290;
    for(const [key,x,top,label]of [['d',mid-200,y+10,'Driver'],['f',mid+60,y,'Swing']]){
      await page.click({x,y:top,width:1,height:1},{time:300});await sleep(120);await page.key(key,0);await sleep(250);await page.key('F2');await sleep(200);await page.send('Input.insertText',{text:label});await sleep(250);await page.key('Escape');await sleep(200);
    }
    // The shapes land with a corner at the pointer; the right-hand arrow of the first one starts a connection.
    await page.click({x:mid-480,y:y+90,width:1,height:1},{time:150});await page.move(mid-140,y+40,250);await sleep(300);await page.shot(`${out}-draw0.png`);
    await page.drag({x:mid-58,y:y+40},{x:mid+95,y:y+40});await sleep(500);await page.shot(`${out}-draw1.png`);await page.mark('b');
    await page.click(say('保存圖表並插入報告','Save diagram and insert'));await page.until("!document.querySelector('.az-diagram-frame')",30000);await page.mark('c');await sleep(3500);await page.mark('d');
    await page.click(say('視覺編輯','Visual'));await sleep(1400);await page.click(say('原始碼','Source'));await sleep(1200);await page.mark('end');await page.shot(`${out}-draw2.png`);
  },
  async together(page){
    await start(page);await ready(page,1500);await page.until("document.body.innerText.match(/已備份|backed up/i)",30000);
    const address=await page.run('location.href'),guest=await open('mei',port+2);
    try{
      const listing=await (await fetch(home.replace('/AzTex/','/control'))).json(),repo=Object.keys(listing.repositories)[0];
      await guest.open(`${home}#report:ada/${repo}`);await guest.until("document.querySelector('.cm-content')",60000);
      await guest.until(`/完整編譯|Full compile|Fully|Complete/i.test(${BADGE})`,60000).catch(()=>{});await sleep(3000);
      await Promise.all([page.film(),guest.film()]);await sleep(300);
      await caret(page,'compare it with theory.');await page.mark('a');await guest.mark('a');
      const first=page.type(' Air first, then water.',55);await sleep(500);
      await caret(guest,'For a small angle the motion follows');await guest.type(' Newton\'s second law:',60);await first;await sleep(1800);
      await page.mark('end');await guest.mark('end');await guest.shot(`${out}-guest.png`);await page.shot(`${out}-host.png`);
      console.log('guest',address.slice(-60),await guest.cut(`${out}-guest`),guest.errors.slice(0,2));
    }finally{await guest.close();}
  },
  async history(page){
    await start(page);await ready(page,1500);
    for(const line of ['We repeat every run three times.','The error bars show one standard deviation.']){await caret(page,'compare it with theory.');await page.type(` ${line}`,5);await sleep(300);await page.click(say('備份','backed up')).catch(()=>{});await sleep(9000);}
    await page.film();await sleep(300);await page.click('.az-report-name');await sleep(500);await page.click(say('版本紀錄','Version history'));await page.until("document.querySelector('.az-version-list button')",10000);await sleep(900);await page.mark('a');await sleep(500);
    await page.click('.az-version-list button:nth-last-child(2)');await sleep(900);await page.click(say('還原此版本','Restore this version'));await sleep(500);await page.click(say('確認還原','Confirm restore'));await page.mark('b');
    await page.until("document.querySelector('.az-history .az-notice[role=status]')",30000);await sleep(900);await page.shot(`${out}-history.png`);await page.click('[data-role=modal-close]');await page.mark('c');await sleep(3000);await page.mark('end');await page.shot(`${out}-history2.png`);
  },
};
const page=await open('ada',port);
try{await scenes[clip](page);console.log(clip,lang,await page.cut(out),'frames',page.errors.slice(0,2));}
catch(error){console.log(clip,lang,error.message);process.exitCode=1;}finally{await page.close();}
