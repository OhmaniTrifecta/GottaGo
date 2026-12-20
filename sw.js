// GottaGo service worker: lets the app open with a weak or missing connection.
// Pages and scripts: network first, saved copy if slow or offline. Your data lives in the page (localStorage), not here.
const CACHE = 'gottago-v3';
const SHELL = ['/', '/app.js?v=3', '/trip.js?v=3', '/extras.js?v=3', '/starter.js?v=3', '/manifest.webmanifest', '/icon-180.png', '/icon-192.png', '/icon-512.png', '/favicon.png', '/icon.svg'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {}));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
const timeout = (ms, p) => new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('timeout')), ms); p.then(v => { clearTimeout(t); res(v); }, e => { clearTimeout(t); rej(e); }); });

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin && url.pathname.startsWith('/api/')) return; // private data: never cached here
  const same = url.origin === location.origin;
  if (req.mode === 'navigate' || (same && /\.(js|webmanifest)$/.test(url.pathname))) {
    const key = req.mode === 'navigate' ? '/' : req;
    const net = fetch(req).then(res => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(key, copy)); } return res; });
    e.respondWith(timeout(3500, net).catch(() => caches.match(key).then(hit => hit || net)));
    return;
  }
  const libs = /(^|\.)(fonts\.(googleapis|gstatic)\.com|cdnjs\.cloudflare\.com|unpkg\.com)$/.test(url.hostname);
  if (!same && !libs) return;
  e.respondWith(caches.match(req).then(hit => {
    const net = fetch(req).then(res => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); } return res; }).catch(() => hit);
    return hit || net;
  }));
});
