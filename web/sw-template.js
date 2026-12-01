// Service worker: all'installazione mette in cache TUTTI i file dell'app (elenco in precache.json),
// così si apre anche offline. Le POST al backend non passano mai dalla cache.
// La versione nel nome della cache è sostituita a ogni build (web/precache-plugin.js): un sw.js diverso fa reinstallare
// il service worker sul telefono, che così mette in cache i file nuovi.
const CACHE = 'app-libri-__VERSION__';

self.addEventListener('install', (e) => {
  e.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      let files = ['./', './index.html'];
      try {
        files = await (await fetch('./precache.json', { cache: 'no-store' })).json();
      } catch {
        /* elenco non disponibile: almeno la shell */
      }
      await cache.addAll(files);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // copertine e servizi esterni: niente cache qui
  e.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(req, { ignoreSearch: true });
      const network = fetch(req)
        .then((res) => {
          if (res.ok) cache.put(req, res.clone());
          return res;
        })
        .catch(() => null);
      if (cached) return cached; // stale-while-revalidate
      const res = await network;
      if (res) return res;
      // Offline e non in cache: per la pagina si usa la shell salvata.
      if (req.mode === 'navigate') return (await cache.match('./')) || Response.error();
      return Response.error();
    })(),
  );
});
