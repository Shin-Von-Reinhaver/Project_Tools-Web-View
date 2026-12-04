/* Service worker: membuat semua alat bisa dibuka offline. VERSION diisi otomatis oleh build/build.py (hash isi situs).
   Pra-cache memakai cache:'reload' dan halaman HTML 'no-cache' agar header Cache-Control hosting (mis. GitHub Pages max-age=600) tidak menahan pembaruan. */
const VERSION='shin-tools-d6ed7a01';
const CORE=['./','index.html','manifest.webmanifest','assets/icon-192.png','assets/icon-512.png','assets/icon.svg','assets/maskable-512.png','assets/apple-touch-icon.png','assets/images.jpeg',
 'tools/pdf-tools.html','tools/image-tools.html','tools/video-tools.html','tools/audio-tools.html','tools/utility-tools.html','tools/dev-tools.html','tools/qr-tools.html','tools/text-tools.html'];
/* Hosting bergaya Cloudflare Workers mengalihkan /tools/x.html ke /tools/x. Respons hasil pengalihan DITOLAK browser bila dipakai untuk navigasi
   (termasuk iframe penampil): halaman gagal dan hanya tampil ikon halaman rusak. Karena itu respons dibuat ulang tanpa tanda "redirected". */
const plain=res=>res.redirected?res.blob().then(b=>new Response(b,{status:res.status,statusText:res.statusText,headers:res.headers})):res;
self.addEventListener('install',e=>{e.waitUntil(caches.open(VERSION).then(c=>Promise.all(CORE.map(u=>fetch(new Request(u,{cache:'reload'})).then(plain).then(res=>res.ok&&c.put(u,res)).catch(()=>{})))).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==VERSION).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const r=e.request;if(r.method!=='GET')return;
  const u=new URL(r.url);if(u.origin!==location.origin)return; // API pihak ketiga (kurs, font) tidak disentuh
  if(r.headers.has('range')||/\.mp4$/.test(u.pathname))return; // video profil: tidak di-cache (permintaan Range 206 tidak bisa disimpan); tidak ada di pra-cache, jadi hanya tersedia saat online
  const isDoc=r.mode==='navigate'||/\.html?$/.test(u.pathname)||u.pathname.endsWith('/');
  if(isDoc){ // jaringan dulu supaya pembaruan cepat terlihat, cadangan dari cache saat offline
    e.respondWith(fetch(r.url,{cache:'no-cache',credentials:'same-origin'}).then(plain).then(res=>{if(res.ok){const cp=res.clone();caches.open(VERSION).then(c=>c.put(r,cp))}return res}).catch(()=>caches.match(r,{ignoreSearch:true}).then(m=>m||caches.match('index.html'))));
  }else{
    e.respondWith(caches.match(r).then(m=>m||fetch(r).then(res=>{if(res.ok){const cp=res.clone();caches.open(VERSION).then(c=>c.put(r,cp))}return res})));
  }
});
