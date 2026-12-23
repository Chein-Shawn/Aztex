// Serves dist/ under /AzTex/ the way the live site does, without the network.
// Usage: node scripts/dev/serve-dist.mjs [port]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const root=path.resolve(import.meta.dirname,'../../dist'),port=Number(process.argv[2]||4180);
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.wasm':'application/wasm','.svg':'image/svg+xml','.png':'image/png','.pdf':'application/pdf'};
http.createServer((request,response)=>{
  const url=new URL(request.url,'http://localhost'),relative=decodeURIComponent(url.pathname).replace(/^\/AzTex\/?/,'')||'index.html';
  const file=path.join(root,relative);
  if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){response.writeHead(404).end();return;}
  response.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','Content-Length':fs.statSync(file).size});
  fs.createReadStream(file).pipe(response);
}).listen(port,'127.0.0.1',()=>console.log(`http://localhost:${port}/AzTex/`));
