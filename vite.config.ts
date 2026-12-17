import { defineConfig } from 'vite';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
export default defineConfig({base:'./',define:{__APP_VERSION__:JSON.stringify(pkg.version)},plugins:[{
 name:'escac-pwa',
 transformIndexHtml(html){
  return html.replace('</body>',`<script>if('serviceWorker' in navigator && !location.pathname.includes('@vite')){window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));}</script></body>`);
 },
 apply:'build',
 closeBundle(){
  const files=readdirSync('dist',{recursive:true,withFileTypes:true}).filter(x=>x.isFile()&&x.name!=='sw.js').map(x=>`${x.parentPath}/${x.name}`.replaceAll('\\','/').replace(/^dist\//,'')).sort();
  const hash=createHash('sha256');for(const f of files)hash.update(f).update(readFileSync(`dist/${f}`));
  const shell=files.map(f=>`./${f}`);
  writeFileSync('dist/sw.js',`const KEY='escac-i-veu-${hash.digest('hex').slice(0,12)}';const SHELL=${JSON.stringify(shell)};
self.addEventListener('install',e=>e.waitUntil(caches.open(KEY).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==KEY&&k.startsWith('escac-i-veu-')).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||new URL(e.request.url).origin!==self.location.origin)return;
e.respondWith(caches.open(KEY).then(async c=>{if(e.request.mode==='navigate'){try{return await fetch(e.request)}catch{return await c.match('./index.html')||Response.error()}}
// Only look up pre-cached, same-origin static build assets; preview servers can add Vary: Origin.
return await c.match(e.request,{ignoreVary:true})||fetch(e.request)}));});`);
 }
}]});
