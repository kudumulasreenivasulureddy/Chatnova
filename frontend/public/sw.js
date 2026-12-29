// Passive self-cleaning service worker — clears old caches without ever hijacking
// or force-reloading active tabs while the user is typing.
const CACHE = 'chatnova-shell-v5';

self.addEventListener('install', () => {
  // Do NOT call self.skipWaiting() — prevents triggering controllerchange reloads mid-session.
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
  );
  // Do NOT call self.clients.claim() — prevents forcing open tabs to reload.
});

self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.pathname.startsWith('/api/')) return;
  e.respondWith(
    fetch(e.request).catch(() => caches.match(e.request))
  );
});
