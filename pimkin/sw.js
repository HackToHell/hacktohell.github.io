// Offline copy of the game. The build fills in the file list and version.
const VERSION='7cb5f77a99f6', FILES=["./","assets/chango-Ck9xYF4C.woff2","assets/grandstander-CQwu0ja0.woff2","assets/index-Bw01-zXZ.js","assets/index-CAIBVdmy.css","assets/wasm-host-C3BIZLlK.js","icons/apple-touch-icon.png","icons/icon-192.png","icons/icon-512.png","icons/maskable-512.png","manifest.webmanifest","pimkin.wasm"], CACHE='pimkin-'+VERSION;
self.addEventListener('install',e=>{ e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES.map(f=>new Request(f,{cache:'reload'}))))); });
self.addEventListener('activate',e=>{ e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('pimkin-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())); });
self.addEventListener('message',e=>{ if(e.data==='activate') self.skipWaiting(); });
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url); if(e.request.method!=='GET'||u.origin!==location.origin) return;
  const home=new URL('./',self.registration.scope).pathname, page=e.request.mode==='navigate'&&(u.pathname===home||u.pathname===home+'index.html');
  e.respondWith(caches.open(CACHE).then(c=>c.match(page?'./':e.request,{ignoreSearch:page})).then(r=>r||fetch(e.request)));
});
