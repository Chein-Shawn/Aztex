// Edits a new report and compiles it again, in a fresh Chrome profile, the way writing goes.
// The second compile is the one that sees everything the first one left behind.
// Usage: node scripts/dev/check-edit.mjs <template-index | file.tex> [base-url] [port]
import path from 'node:path';
import {browser} from './demo/browser.mjs';
const [what='0',base='https://www.vocaldive.com/AzTex/',port='9560']=process.argv.slice(2);
const page=await browser({port:Number(port),scale:1});
const badge="document.querySelector('.az-live-badge')?.textContent||''",failed="/編譯失敗|Compilation failed/.test(document.body.innerText)";
try{
  await page.open(base);await page.until("document.querySelectorAll('.az-paper .az-primary').length>1");
  const start=Date.now();
  if(/\.tex$/.test(what))await page.files('input[type=file]',[path.resolve(what)]);
  else await page.run(`document.querySelectorAll('.az-paper .az-primary')[${Number(what)}].click()`);
  await page.until("[...document.querySelectorAll('.pdfViewer .page canvas, .renderer-page canvas')].some(c=>c.width>0)||"+failed,60000);
  const first=Date.now()-start;await page.sleep(4000);
  const before=await page.run(failed);
  await page.run("document.addEventListener('aztex-compiler-attempt',e=>(window.__engines??=[]).push(e.detail.engine))");
  await page.run(String.raw`(()=>{const c=document.querySelector('.cm-content'),v=c.cmTile?.view||c.cmView.view,at=v.state.doc.toString().lastIndexOf('\\end{document}');v.dispatch({changes:{from:at,insert:'\nMeasured text.\n'}})})()`);
  await page.sleep(300);const again=Date.now();await page.run("document.dispatchEvent(new CustomEvent('trigger-compile'))");
  await page.until("window.__engines",5000);await page.sleep(300);
  await page.until("!/停止編譯|Stop/.test(document.querySelector('.lab-compile-label')?.textContent||'')",40000);
  const second=Date.now()-again;await page.sleep(700);
  console.log(JSON.stringify({what:path.basename(what),firstPdfMs:first,secondCompileMs:second,engines:await page.run('window.__engines'),failed:[before,await page.run(failed)],badge:await page.run(badge)}));
}catch(error){console.log(what,error.message);process.exitCode=1;}finally{await page.close();}
