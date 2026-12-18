// Offline support: always try the network first, fall back to the last copy we saw.
// Same-origin GET requests only; nothing is served stale while the network works.
const CACHE = 'varadharaja-v1';
const SHELL = ['/', '/assets/app.css', '/assets/shared.js', '/assets/app.js', '/assets/film.js', '/assets/global-cinematic-wave.js', '/assets/varadharaja-header-logo.png', '/showtimes.json'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {}).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  // schedule requests carry a cache-busting ?ts=; store them under one key
  const key = /^\/(api\/showtimes|showtimes\.json)$/.test(url.pathname) ? new Request(url.origin + '/showtimes.json') : req;
  e.respondWith(
    fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(key, copy)); }
      return res;
    }).catch(() => caches.match(key, { ignoreSearch: key === req }).then(hit => hit || (req.mode === 'navigate' ? caches.match('/') : Response.error())))
  );
});
