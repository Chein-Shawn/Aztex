// One-time GitHub App registration helper. Secrets stay in an ignored local file.
import http from 'node:http';
import {randomBytes,createPrivateKey} from 'node:crypto';
import {writeFile,chmod} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const directory=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const state=randomBytes(32).toString('hex');
const output=path.join(directory,'app.secrets.json');
let consumed=false,created=false;
const manifest={name:'Aztex for LaTeX',url:'https://www.vocaldive.com/AzTex/',description:'Private LaTeX reports, live collaboration, and browser-local compilation.',public:true,redirect_url:'http://127.0.0.1:8788/callback',callback_urls:['https://lab-api.vocaldive.com/auth/callback'],setup_url:'https://www.vocaldive.com/AzTex/',hook_attributes:{url:'https://lab-api.vocaldive.com/webhook',active:true},default_events:['push'],default_permissions:{contents:'write',metadata:'read',administration:'write'},setup_on_update:true,request_oauth_on_install:false};
const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const page=content=>`<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Aztex GitHub 設定</title><style>body{font:18px system-ui;line-height:1.7;max-width:760px;margin:60px auto;padding:24px;color:#193f3c;background:#f5faf7}button{padding:14px 24px;background:#17675b;color:white;border:0;border-radius:10px;font-size:18px}pre{white-space:pre-wrap;background:white;padding:20px;border-radius:12px}</style>${content}</html>`;
const server=http.createServer(async(request,response)=>{
  response.setHeader('Cache-Control','no-store');response.setHeader('X-Content-Type-Options','nosniff');response.setHeader('Referrer-Policy','no-referrer');
  if(request.headers.host!=='127.0.0.1:8788'){response.writeHead(403).end();return;}
  const url=new URL(request.url,'http://127.0.0.1:8788');
  if(request.method!=='GET'){response.writeHead(405).end();return;}
  response.setHeader('Content-Type','text/html; charset=utf-8');
  if(url.pathname==='/') {
    response.end(page(`<h1>建立 VocalDive 的 GitHub 應用程式</h1><p>這是網站擁有者只需做一次的設定。你會前往 GitHub 官方頁面，確認名稱與權限後建立應用程式。</p><ul><li>指定儲存庫的內容讀寫，用於報告與 Git 備份。</li><li>基本儲存庫資料唯讀，用於辨識專案。</li><li>接收 push 通知，用於提示網站外的修改。</li><li>不要求管理 GitHub 帳戶、修改儲存庫設定、Actions 或組織的權限。</li></ul><p>應用程式建立後仍須由各專案擁有者選擇安裝到哪些報告儲存庫；建立應用程式本身不會公開私人報告。</p><form action="https://github.com/settings/apps/new?state=${state}" method="post"><input type="hidden" name="manifest" value="${escape(JSON.stringify(manifest))}"><button type="submit">前往 GitHub 確認設定</button></form>`));return;
  }
  if(url.pathname==='/callback') {
    if(consumed||url.searchParams.get('state')!==state||!url.searchParams.get('code')){response.writeHead(400).end(page('<h1>設定連結已失效</h1><p>請回到設定首頁重新開始。</p>'));return;}
    consumed=true;
    try {
      const code=url.searchParams.get('code');if(!/^[a-zA-Z0-9_-]{1,256}$/.test(code))throw new Error('Invalid registration code');
      const result=await fetch(`https://api.github.com/app-manifests/${encodeURIComponent(code)}/conversions`,{method:'POST',headers:{Accept:'application/vnd.github+json','User-Agent':'Aztex-Setup','X-GitHub-Api-Version':'2022-11-28'}});
      if(!result.ok)throw new Error(`GitHub registration failed (${result.status})`);
      const data=await result.json();
      const secrets={GITHUB_APP_ID:String(data.id),GITHUB_CLIENT_ID:data.client_id,GITHUB_CLIENT_SECRET:data.client_secret,GITHUB_PRIVATE_KEY:createPrivateKey(data.pem).export({type:'pkcs8',format:'pem'}).toString(),GITHUB_WEBHOOK_SECRET:data.webhook_secret,GITHUB_APP_SLUG:data.slug,SESSION_KEY:randomBytes(32).toString('base64')};
      if(Object.values(secrets).some(value=>typeof value!=='string'||!value))throw new Error('Incomplete GitHub registration');
      await writeFile(output,JSON.stringify(secrets,null,2),{mode:0o600,flag:'wx'});await chmod(output,0o600);created=true;
      console.log('GitHub App registered. Its credentials are stored in the ignored local secrets file. No credentials are printed.');
      response.end(page('<h1>GitHub 應用程式已建立</h1><p>設定已安全保存在本機，沒有顯示或提交任何金鑰。請回到 Codex，我會接著完成後端設定與實際登入測試。</p>'));
    }catch(error){response.writeHead(500).end(page(`<h1>設定尚未完成</h1><p>${escape(error.message)}</p><p>請回到 Codex 處理，不要在聊天中貼上密鑰。</p>`));}
    return;
  }
  if(url.pathname==='/status'){response.setHeader('Content-Type','application/json');response.end(JSON.stringify({created}));return;}
  response.writeHead(404).end();
});
server.listen(8788,'127.0.0.1',()=>console.log('Open http://127.0.0.1:8788/ to review the one-time GitHub App setup.'));
process.on('SIGINT',()=>server.close(()=>process.exit(0)));
