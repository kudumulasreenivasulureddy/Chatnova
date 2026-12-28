const CACHE = 'chatnova-shell-v4'; // bumped for clean production login UI & auto-connect

const ASSETS = ['./', './index.html', './icon.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Network-first: always try the network for a fresh copy first (so code changes show up
// immediately on reload), and only fall back to the cached shell when offline. The old
// version of this file was cache-first, which meant once the shell was cached it could
// never be refreshed by a normal reload — a real bug, not just a dev-mode annoyance.
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.pathname.startsWith('/api/')) return;
  e.respondWith(
    fetch(e.request)
      .then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; })
      .catch(() => caches.match(e.request).then((c) => c || caches.match('./index.html')))
  );
});
