// Offline support. Everything is fetched network-first so a deploy or a local
// edit always wins, and the cached copy only answers when the network cannot.
// The page tells the worker which files it loaded, so there is no file list to
// keep in step with the source tree.
//
// The cache name is stamped with the deployed commit SHA by the GitHub Pages
// workflow (it rewrites _site/sw.js), so every deploy rotates the cache and the
// activate handler deletes every other 'solistation-' cache. Locally the name
// stays 'solistation-dev' (the dev server sends no-store and sw.js is
// network-first). Do not hand-edit this value.
const CACHE = 'solistation-dev';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith('solistation-') && key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  const urls = event.data?.precache;
  if (!Array.isArray(urls)) return;
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(urls.map(async (url) => {
      if (new URL(url, self.location.href).origin !== self.location.origin) return;
      if (await cache.match(url)) return;
      const res = await fetch(url, { cache: 'no-cache' }).catch(() => null);
      if (res?.ok) await cache.put(url, res);
    }));
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return res;
    } catch (err) {
      const hit = await cache.match(req, { ignoreSearch: req.mode === 'navigate' });
      if (hit) return hit;
      throw err;
    }
  })());
});
