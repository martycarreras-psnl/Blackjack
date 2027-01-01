// Service worker. The build fills in the version and the list of files to keep.
const CACHE = 'blackjack-' + '__VERSION__';
const FILES = ['__FILES__'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (k.startsWith('blackjack-') && k !== CACHE) await caches.delete(k);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (e) => {
  if (e.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const scope = new URL(self.registration.scope).pathname;
      const page = e.request.mode === 'navigate' && (url.pathname === scope || url.pathname === `${scope}index.html`);
      return (await cache.match(page ? FILES[0] : e.request, { ignoreSearch: true })) ?? fetch(e.request);
    })(),
  );
});
