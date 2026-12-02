// 只缓存静态文件。修改静态文件后请把 CACHE 版本号 +1。
// 不要缓存 api/：家庭数据和文件必须每次向服务器要，也不能把未登录的响应留下来。
const CACHE = 'family-hub-pro-v9';
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './favicon.ico',
  './assets/styles.css',
  './assets/logo.png',
  './assets/logo.svg',
  './assets/icon.svg',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/apple-touch-icon.png',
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

// 样式和标志走网络优先，减少换标之后还看到旧图。其余静态文件用 stale-while-revalidate。
// API 和上传文件一律走网络，不写入缓存。ignoreSearch 让 ?v= 只用来促使浏览器重新取文件。
const FRESH = /\/(styles\.css|logo\.(png|svg)|icon.*|apple-touch-icon\.png|favicon\.ico)$/;
self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf('/api/') !== -1) return;
  if (req.method !== 'GET') return;
  if (FRESH.test(url.pathname)) {
    e.respondWith(
      caches.open(CACHE).then((cache) =>
        fetch(req)
          .then((res) => {
            if (res && res.ok) cache.put(req, res.clone());
            return res;
          })
          .catch(() => cache.match(req, { ignoreSearch: true }))
      )
    );
    return;
  }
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
