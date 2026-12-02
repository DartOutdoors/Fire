// Service worker: makes the installed app work offline and delivers updates.
// The build script (scripts/build-web.mjs) fills in BUILD and FILES for each deployment, so every
// deployment produces a new sw.js; the browser notices, installs it in the background and the app
// offers "Update now".
const BUILD = '__BUILD__';
const FILES = ['__FILES__'];
const CACHE = `fht-${BUILD}`;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith('fht-') && key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (req.mode === 'navigate') return (await cache.match('./index.html')) || fetch(req);
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    const res = await fetch(req);
    // cache anything else fetched later (e.g. PDF font / character map files) for offline use
    if (res.ok) cache.put(req, res.clone());
    return res;
  })());
});
