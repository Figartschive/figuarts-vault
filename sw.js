// Figuarts Vault service worker.
// App shell: cache-first. Catalog/price data: network-first so weekly updates show up.
const CACHE = 'figuarts-vault-v6';
const SHELL = ['./', './index.html', './css/app.css', './js/price-reader.js', './js/app.js', './manifest.webmanifest', './icon.svg', './icons/apple-touch-icon.png', './icons/icon-192.png'];

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)));
});

self.addEventListener('activate', e => e.waitUntil(Promise.all([
  self.clients.claim(),
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('figuarts-vault-') && k !== CACHE).map(k => caches.delete(k))))
])));

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // product photos etc. go straight to the network
  // Network-first for everything on our own origin so updates show immediately; cache is the offline fallback.
  {
    e.respondWith(fetch(req).then(res => {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(req, copy));
      return res;
    }).catch(() => caches.match(req).then(r => r || caches.match('./index.html'))));
    return;
  }
});
