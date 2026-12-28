// Baseline Testing offline support: keeps a copy of the app, its fonts and logos on the device so it opens with no signal.
const VERSION = 'baseline-2026-12-28-signup2';
const CORE=['./','./index.html','./account.js','./manifest.webmanifest','./icon.svg','./icon-180.png','./icon-512.png',
  './dar-mark.svg','./dar-logo-dark.svg','./dar-logo-light.svg',
  './fonts/BarlowCondensed-Bold.woff','./fonts/BarlowCondensed-ExtraBold.woff',
  './fonts/figtree-latin-400-normal.woff2','./fonts/figtree-latin-600-normal.woff2','./fonts/figtree-latin-700-normal.woff2','./fonts/figtree-latin-800-normal.woff2'];
self.addEventListener('install',e=>{
  e.waitUntil(caches.open(VERSION).then(c=>c.addAll(CORE)).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',e=>{
  e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==VERSION).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});
// the page: try the network briefly (to pick up updates), fall back to the saved copy straight away
function pageRequest(req){
  return new Promise(resolve=>{
    let done=false;
    const fromCache=()=>caches.match('./index.html').then(r=>{ if(!done&&r){ done=true; resolve(r); } });
    const timer=setTimeout(fromCache,2500);
    fetch(req).then(res=>{
      if(res&&res.ok){ const copy=res.clone(); caches.open(VERSION).then(c=>c.put('./index.html',copy)); }
      clearTimeout(timer); if(!done){ done=true; resolve(res); }
    }).catch(()=>{ clearTimeout(timer); caches.match('./index.html').then(r=>{ if(!done){ done=true; resolve(r||Response.error()); } }); });
  });
}
self.addEventListener('fetch',e=>{
  const req=e.request, url=new URL(req.url);
  if(req.method!=='GET') return;
  if(req.mode==='navigate'){ e.respondWith(pageRequest(req)); return; }
  // fonts, logos and icons from this site: saved copy first
  if(url.origin===self.location.origin){
    e.respondWith(caches.match(req).then(hit=>hit||fetch(req).then(res=>{ if(res&&res.ok){ const copy=res.clone(); caches.open(VERSION).then(c=>c.put(req,copy)); } return res; })));
  }
});
