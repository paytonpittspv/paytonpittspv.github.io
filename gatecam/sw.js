// GateCamLive offline support: keeps a copy of the app on the device so it opens with no signal.
const VERSION='gcl-2027-01-01g';
const CORE=['./','./index.html','./privacy.html','./terms.html','./licenses.html','./manifest.webmanifest','./icon.svg','./icon-180.png','./icon-512.png','./fonts/figtree-latin.woff2','./fonts/figtree-ext.woff2',...['setup','mark','time','review','share'].map(n=>'./intro/'+n+'.webp')];
self.addEventListener('install',e=>{
  e.waitUntil(caches.open(VERSION).then(c=>c.addAll(CORE.map(u=>new Request(u,{cache:'reload'})))).then(()=>self.skipWaiting()));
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
    fetch(req.url,{cache:'no-cache'}).then(res=>{
      if(res&&res.ok){ const copy=res.clone(); caches.open(VERSION).then(c=>c.put('./index.html',copy)); }
      clearTimeout(timer); if(!done){ done=true; resolve(res); }
    }).catch(()=>{ clearTimeout(timer); caches.match('./index.html').then(r=>{ if(!done){ done=true; resolve(r||Response.error()); } }); });
  });
}
self.addEventListener('fetch',e=>{
  const req=e.request, url=new URL(req.url);
  if(req.method!=='GET') return;
  // privacy, terms and licenses opened as pages must never be saved as the app page
  if(req.mode==='navigate' && !/\/(privacy|terms|licenses)\.html$/.test(url.pathname)){ e.respondWith(pageRequest(req)); return; }
  // icons and other files from this site: saved copy first
  if(url.origin===self.location.origin){
    e.respondWith(caches.match(req).then(hit=>hit||fetch(req).then(res=>{ if(res&&res.ok){ const copy=res.clone(); caches.open(VERSION).then(c=>c.put(req,copy)); } return res; })));
  }
});
