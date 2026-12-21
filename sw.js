/* 轻量离线缓存与热更新骨架（联网优先强制绕过旧 HTTP 缓存，断网自动回退本地缓存） */
const CACHE_NAME = 'pocket-toolbox-v2.7.0';
const ASSETS = [
  './',
  './index.html',
  './styles.css?v=2.7.0',
  './manifest.json',
  './js/icons.js?v=2.7.0',
  './js/emoji-lib.js?v=2.7.0',
  './js/db.js?v=2.7.0',
  './js/storage.js?v=2.7.0',
  './js/app-rules.js?v=2.7.0',
  './js/rules.js?v=2.7.0',
  './js/cloud.js?v=2.7.0',
  './js/ai-parser.js?v=2.7.0',
  './js/bridge.js?v=2.7.0',
  './js/registry.js?v=2.7.0',
  './js/modules/home.js?v=2.7.0',
  './js/modules/ledger.js?v=2.7.0',
  './js/modules/assets.js?v=2.7.0',
  './js/modules/adskip.js?v=2.7.0',
  './js/modules/settings.js?v=2.7.0',
  './js/app.js?v=2.7.0'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const reqUrl = new URL(event.request.url);
  // 仅对同源静态资源做 cache-no-store 联网优先更新，不影响外部 API（如 GitHub / GKD 订阅）
  if (reqUrl.origin !== self.location.origin) return;
  event.respondWith(
    fetch(event.request, { cache: 'no-store' })
      .then((response) => {
        if (response && response.status === 200) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});
