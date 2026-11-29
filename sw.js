const V='mds-shell-v2',SC=self.registration.scope,SHELL=['./','app.css','core.js','screens-main.js','screens-catalog.js','screens-money.js','screens-more.js','boot.js','local.js','vendor/jsQR.js','vendor/sql-wasm.js','vendor/sql-wasm.wasm','vendor/qrcode.js','core/util.js','core/page.js','core/publish.js','core/api.js','manifest.json','img/icon-192.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>Promise.all(SHELL.map(u=>c.add(u).catch(()=>{})))).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==V&&x!=='tm-files'&&x!=='tm-backups').map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
// ملفات التطبيق (/files/<اسم>): من التخزين المحلي، وإلا من ملفات الـ seed المرفقة، وإلا من السيرفر (وضع الـ Hub)
async function serveFile(req,name){const c=await caches.open('tm-files');let r=await c.match(self.location.origin+'/__files/'+name);
 if(!r){const s=await fetch(new URL('seed/files/'+name,SC)).catch(()=>null);if(s&&s.ok)r=s;}
 if(!r){const n=await fetch(req).catch(()=>null);if(n&&n.ok)return n;}
 if(!r)return new Response('not found',{status:404});
 const rg=req.headers.get('range');if(rg){const m=/bytes=(\d*)-(\d*)/.exec(rg);const b=await r.blob();const st=m[1]?+m[1]:0,en=m[2]?Math.min(+m[2],b.size-1):b.size-1;return new Response(b.slice(st,en+1),{status:206,headers:{'Content-Type':b.type||r.headers.get('Content-Type')||'application/octet-stream','Content-Range':`bytes ${st}-${en}/${b.size}`,'Accept-Ranges':'bytes'}})}
 return r}
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==self.location.origin)return;
 const fm=/\/files\/([^/]+)$/.exec(u.pathname);if(fm&&!u.pathname.includes('/seed/'))return e.respondWith(serveFile(e.request,decodeURIComponent(fm[1])));
 if(u.pathname.includes('/api/')||/\/d\/[a-z0-9]{20}\//.test(u.pathname))return;
 e.respondWith(fetch(e.request).then(r=>{if(r.ok){const cp=r.clone();caches.open(V).then(c=>c.put(e.request,cp))}return r}).catch(()=>caches.match(e.request).then(r=>r||caches.match(SC))))});
