// 离线缓存：首次打开后，再次访问即使断网也能使用。修改任何静态文件后请把版本号 +1。
const CACHE = 'family-hub-pro-v6';
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './assets/styles.css',
  './assets/icon.svg',
  './assets/leaflet/leaflet.css',
  './assets/leaflet/leaflet.js',
  './assets/leaflet/images/marker-icon.png',
  './assets/leaflet/images/marker-icon-2x.png',
  './assets/leaflet/images/marker-shadow.png',
  './assets/leaflet/images/layers.png',
  './assets/leaflet/images/layers-2x.png',
  './assets/geo.js',
  './assets/content.js',
  './assets/data.js',
  './assets/core.js',
  './assets/puzzles.js',
  './assets/kids.js',
  './assets/study.js',
  './assets/public.js',
  './assets/parents.js',
  './assets/app.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

// Stale-while-revalidate：先用缓存秒开，同时在后台拉取新版本。
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    caches.open(CACHE).then((cache) =>
      cache.match(req, { ignoreSearch: true }).then((cached) => {
        const network = fetch(req)
          .then((res) => {
            if (res && res.ok) cache.put(req, res.clone());
            return res;
          })
          .catch(() => cached || (req.mode === 'navigate' ? cache.match('./index.html') : undefined));
        return cached || network;
      })
    )
  );
});
