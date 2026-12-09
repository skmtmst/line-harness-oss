// 配備に使う本物のヘッダーで、生成済み見本を手元だけに配信する。
import {createServer} from 'node:http';
import {readFileSync,existsSync,statSync} from 'node:fs';
import {resolve,extname} from 'node:path';
import {securityHeaders,assertPreviewPolicy} from '../../security/csp-policy.mjs';
const root=resolve('apps/web/public'),headersSource=readFileSync(resolve(root,'_headers'),'utf8');
assertPreviewPolicy(securityHeaders(headersSource,'/customer-booking-preview/index.html'));
let writes=0;
const server=createServer((req,res)=>{
 const url=new URL(req.url,'http://localhost');
 if(req.method!=='GET'){writes++;res.writeHead(405);return res.end()}
 const headers=securityHeaders(headersSource,url.pathname);
 if(url.pathname==='/__preview-counts'){res.writeHead(200,{'content-type':'application/json'});return res.end(JSON.stringify({writes}))}
 if(url.pathname==='/__preview-policy'){
  res.writeHead(200,{...headers,'content-type':'text/html;charset=utf-8'});
  return res.end('<!doctype html><title>配備ヘッダーの見本検査</title><iframe title="隔離した見本" src="/customer-booking-preview/index.html" width="390" height="788" sandbox="allow-scripts allow-same-origin"></iframe><script src="/__preview-policy.js"></script>');
 }
 if(url.pathname==='/__preview-policy.js'){
  res.writeHead(200,{...headers,'content-type':'text/javascript'});
  return res.end(`window.addEventListener('message',e=>{const f=document.querySelector('iframe');if(e.origin!==location.origin||e.source!==f.contentWindow||e.data?.type!=='musubo:booking-preview:ready')return;f.contentWindow.postMessage({type:'musubo:booking-preview:config',kind:'salon',accountName:'見本の店',look:{preset:'line',primaryColor:null,backgroundColor:null,headingFont:'default'}},location.origin)});`);
 }
 const file=resolve(root,`.${decodeURIComponent(url.pathname)}`);
 if(!file.startsWith(root+'/')||!existsSync(file)||!statSync(file).isFile()){res.writeHead(404);return res.end()}
 const type={'.html':'text/html;charset=utf-8','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'}[extname(file)]??'application/octet-stream';
 res.writeHead(200,{...headers,'content-type':type});res.end(readFileSync(file));
});
server.listen(4194,'127.0.0.1',()=>console.log('preview policy QA http://127.0.0.1:4194/__preview-policy'));
