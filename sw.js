// 只缓存静态文件。修改静态文件后请把 CACHE 版本号 +1，并一起改 index.html / assets/data.js 里的 ?v=。
// 不要缓存 api/：家庭数据和文件必须每次向服务器要，也不能把未登录的响应留下来。
// 安装时只预缓存登录页要用的小文件。地图、大图标和登录后的功能脚本等真正打开时再缓存，避免第一次进门被它们堵住。
const CACHE = 'family-hub-pro-v12';
const ASSET_V = '12';
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './favicon.ico',
  './assets/icon.svg?v=' + ASSET_V,
  './assets/styles.css?v=' + ASSET_V,
  './assets/logo.png?v=' + ASSET_V,
  './assets/data.js?v=' + ASSET_V,
  './assets/core.js?v=' + ASSET_V,
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

// 静态文件用 stale-while-revalidate，缓存键带上 ?v=，所以换版本号会重新取，重复打开仍先用已缓存的那一份。
// 标志不再每次都先走网络。API 和上传文件一律走网络，不写入缓存。
self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf('/api/') !== -1) return;
  if (req.method !== 'GET') return;
  e.respondWith(
    caches.open(CACHE).then((cache) =>
      cache.match(req).then((cached) => {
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
