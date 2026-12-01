const VERSION = __PWA_VERSION__;
const ASSETS = __PWA_ASSETS__;
const BASE = new URL('./', self.location.href);
const PREFIX = 'shiori-pwa:' + BASE.href + ':';
const CACHE = PREFIX + VERSION;
const URLS = new Set(ASSETS.map(path => new URL(path, BASE).href));
const HOME = new URL('index.html', BASE).href;

self.addEventListener('install', event => {
  // A failed download leaves the previous complete app available.
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(CACHE);
      await cache.addAll([...URLS].map(url => new Request(url, { cache: 'reload', credentials: 'same-origin' })));
    } catch (error) { await caches.delete(CACHE); throw error; }
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    // No skipWaiting: updates become active after all old app windows close.
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith(PREFIX) && name !== CACHE).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== BASE.origin || !url.pathname.startsWith(BASE.pathname)) return;
  const home = request.mode === 'navigate' && [BASE.pathname, new URL(HOME).pathname].includes(url.pathname);
  // Only bundled assets are handled. APIs, databases, arbitrary URLs and user data bypass this cache.
  if (!home && (url.search || !URLS.has(url.href))) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(home ? HOME : url.href);
    if (cached) return cached;
    // Recover evicted entries without adding runtime/user-generated resources to the cache.
    return fetch(request);
  })());
});
