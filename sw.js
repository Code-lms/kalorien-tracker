// Service Worker: hält App-Dateien und BLS-Daten offline bereit.
// Bei jeder neuen Version CACHE hochzählen, damit Geräte die neuen Dateien holen.
const CACHE = 'fatbelly-0.3.0';
const ASSETS = [
  './',
  'index.html',
  'css/app.css',
  'js/app.js',
  'js/foods.js',
  'js/supabase.js',
  'js/config.js',
  'data/bls.json',
  'manifest.webmanifest',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
];

self.addEventListener('install', (ev) => {
  ev.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (ev) => {
  ev.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (ev) => {
  const req = ev.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Datenbank und Login immer live, nie aus dem Cache
  if (url.hostname.endsWith('supabase.co')) return;
  const sameOrigin = url.origin === self.location.origin;
  if (!sameOrigin && url.hostname !== 'cdn.jsdelivr.net') return;

  // Stale-while-revalidate: sofort aus dem Cache, im Hintergrund aktualisieren
  ev.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(req, { ignoreSearch: sameOrigin });
      const network = fetch(req)
        .then((res) => { if (res.ok) cache.put(req, res.clone()); return res; })
        .catch(() => cached);
      return cached || network;
    }),
  );
});
