// Turns the takes of record.mjs into a short silent clip and a still picture of it.
// Usage: node scripts/dev/demo/cut.mjs <clip> <zh|en> <folder with takes> <output folder>
import {spawn} from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {browser} from './browser.mjs';
const [clip,lang,takes,out]=process.argv.slice(2),zh=lang==='zh',FPS=30,say=(a,b)=>zh?a:b;
const wide={x:236,y:130,w:1044};
// from/to: a mark and how many milliseconds after it; speed: how much faster than life.
const cuts={
  live:{title:say('邊寫\n邊看 PDF','Write.\nSee the PDF.'),shots:[
    {from:['a',-500],to:['a',1500],speed:1,view:{x:286,y:255,w:920},say:say('停手一下，PDF 就更新了','Pause, and the PDF is up to date')},
    {from:['a',1500],to:['a',3300],speed:1,view:{x:286,y:255,w:920},next:{x:735,y:270,w:480},say:say('停手一下，PDF 就更新了','Pause, and the PDF is up to date')},
    {from:['b',-300],to:['end',0],speed:1,view:{x:286,y:420,w:920},say:say('不必等整份重新編譯','No waiting for a full compile')}]},
  repair:{title:say('一鍵\n除錯','Fix it\nall at once'),shots:[
    {from:['a',-1000],to:['a',400],speed:1,view:{x:640,y:60,w:640},say:say('每個錯誤都說清楚在哪裡','Every problem says where it is')},
    {from:['b',-150],to:['c',-650],speed:.75,view:{x:800,y:110,w:480},say:say('先試編譯，再說明每項修改','Tried first, every change explained')},
    {from:['c',-650],to:['c',60],speed:.75,view:{x:800,y:520,w:480},say:say('按一下就套用','One press to apply')},
    {from:['end',-1500],to:['end',0],speed:.9,jump:true,view:wide,say:say('錯誤 4 → 0','Errors 4 → 0')}]},
  together:{title:say('兩個人\n同一份報告','Two people.\nOne report.'),shots:[
    {from:['a',-300],to:['a',1700],speed:1,pair:'guest',view:{x:285,y:150,w:400},say:say('一起寫，看得到彼此的游標','Write together, see each other’s cursor')},
    {from:['a',1700],to:['end',-900],speed:1.1,pair:'guest',view:{x:285,y:255,w:380},say:say('一起寫，看得到彼此的游標','Write together, see each other’s cursor')},
    {from:['end',-900],to:['end',0],speed:.8,jump:true,view:wide,say:say('修改自動合併','Edits merge by themselves')}]},
  draw:{title:say('畫圖\n不用離開','Draw without\nleaving'),shots:[
    {from:['a',200],to:['b',0],speed:2.6,view:{x:330,y:330,w:660},say:say('在 Aztex 裡畫流程圖','Draw diagrams inside Aztex')},
    {from:['c',900],to:['d',0],speed:1.7,jump:true,view:wide,say:say('存檔後直接出現在報告裡','Saved straight into the report')},
    {from:['d',200],to:['end',0],speed:1.7,view:{x:236,y:120,w:560},say:say('原始碼、視覺編輯隨時切換','Switch between source and visual')}]},
  history:{title:say('每一版\n都找得回來','Every version,\nstill there'),shots:[
    {from:['a',-1900],to:['a',500],speed:1.5,view:{x:0,y:0,w:1280},next:{x:245,y:130,w:800},say:say('自動備份到你的 GitHub','Backed up to your own GitHub')},
    {from:['a',500],to:['b',300],speed:1.2,view:{x:245,y:210,w:800},say:say('選一個版本就能還原','Pick a version to restore')},
    {from:['c',-200],to:['end',0],speed:1.6,jump:true,view:wide,say:say('先前的版本也都留著','Earlier versions stay, too')}]},
};
const server=http.createServer(async(request,response)=>{const file=decodeURIComponent(new URL(request.url,'http://x').pathname);try{const body=await fs.readFile(file==='/'?path.join(import.meta.dirname,'cut.html'):path.join(path.resolve(takes),file));response.setHeader('Content-Type',file==='/'?'text/html':file.endsWith('.json')?'application/json':'image/jpeg');response.end(body);}catch{response.writeHead(404).end();}}).listen(0,'127.0.0.1');
await new Promise(resolve=>server.on('listening',resolve));
const page=await browser({port:9700+Object.keys(cuts).indexOf(clip)*2+(zh?0:1),scale:1});
try{
  await page.open(`http://127.0.0.1:${server.address().port}/`);await page.until('window.paint');
  const marks=await page.run(`load('main','f-${clip}-${lang}')`);if(clip==='together')await page.run(`load('guest','f-${clip}-${lang}-guest')`);
  const cut=cuts[clip],when=([name,more])=>{if(marks[name]===undefined)throw new Error(`The take has no mark ${name}.`);return Math.max(0,marks[name]+more);};
  cut.shots=cut.shots.map(({from,to,speed,...shot})=>({film:'main',...shot,from:when(from),to:when(to),length:(when(to)-when(from))/1000/speed}));
  // The title covers the first moments, and the last picture rests before the clip repeats.
  cut.shots[0].length+=.55;const length=cut.shots.reduce((sum,shot)=>sum+shot.length,0)+.7;
  await fs.mkdir(out,{recursive:true});const name=path.join(out,`${clip}-${lang}`);
  const video=spawn('ffmpeg',['-y','-loglevel','error','-f','image2pipe','-framerate',String(FPS),'-c:v','mjpeg','-i','-','-an','-c:v','libx264','-preset','slow','-crf','26','-pix_fmt','yuv420p','-movflags','+faststart',`${name}.mp4`],{stdio:['pipe','inherit','inherit']});
  let still;const count=Math.round(length*FPS),show=Math.round((length-1)*FPS);
  for(let frame=0;frame<count;frame++){const bytes=Buffer.from(await page.run(`paint(${JSON.stringify(cut)},${frame/FPS})`),'base64');if(frame===show)still=bytes;if(!video.stdin.write(bytes))await new Promise(resolve=>video.stdin.once('drain',resolve));}
  video.stdin.end();const code=await new Promise(resolve=>video.on('close',resolve));if(code)throw new Error(`ffmpeg ${code}`);
  await fs.writeFile(`${name}.jpg`,still);await new Promise(resolve=>spawn('ffmpeg',['-y','-loglevel','error','-i',`${name}.jpg`,'-c:v','libwebp','-quality','78',`${name}.webp`],{stdio:'inherit'}).on('close',resolve));await fs.rm(`${name}.jpg`);
  console.log(clip,lang,`${length.toFixed(1)} s`,`${((await fs.stat(`${name}.mp4`)).size/1024).toFixed(0)} KB`);
}catch(error){console.log(clip,lang,error.message);process.exitCode=1;}finally{await page.close();server.close();}
