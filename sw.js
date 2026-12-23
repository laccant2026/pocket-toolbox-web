/* 轻量离线缓存与热更新骨架（联网优先强制绕过旧 HTTP 缓存，断网自动回退本地缓存） */
const CACHE_NAME = 'pocket-toolbox-v3.11.1';
const ASSETS = [
  './',
  './index.html',
  './styles.css?v=3.11.1',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './native-rules.json',
  './js/icons.js?v=3.11.1',
  './js/emoji-lib.js?v=3.11.1',
  './js/db.js?v=3.11.1',
  './js/storage.js?v=3.11.1',
  './js/app-rules.js?v=3.11.1',
  './js/rules.js?v=3.11.1',
  './js/cloud.js?v=3.11.1',
  './js/ai-parser.js?v=3.11.1',
  './js/bridge.js?v=3.11.1',
  './js/registry.js?v=3.11.1',
  './js/modules/home.js?v=3.11.1',
  './js/modules/ledger.js?v=3.11.1',
  './js/modules/assets.js?v=3.11.1',
  './js/modules/adskip.js?v=3.11.1',
  './js/modules/quota.js?v=3.11.1',
  './js/modules/settings.js?v=3.11.1',
  './js/app.js?v=3.11.1'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('pocket-toolbox-v') && k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const reqUrl = new URL(event.request.url);
  // 仅对同源静态资源做 cache-no-store 联网优先更新，不影响外部 API（如 GitHub / GKD 订阅）
  if (reqUrl.origin !== self.location.origin || !reqUrl.href.startsWith(self.registration.scope)) return;
  // 版本探测必须使用真实网络响应，不能回退至旧缓存。
  if (reqUrl.searchParams.has('pt_check')) return;
  reqUrl.hash = '';
  if (!ASSETS.some(path => new URL(path, self.registration.scope).href === reqUrl.href)) return;
  const responsePromise = fetch(event.request, { cache: 'no-store' });
  event.waitUntil(responsePromise.then(async response => {
    if (response.ok && !response.redirected) {
      const copy = response.clone();
      const cache = await caches.open(CACHE_NAME);
      await cache.put(event.request, copy);
    }
  }).catch(() => {}));
  event.respondWith(responsePromise.catch(async () => {
    const cache = await caches.open(CACHE_NAME);
    return await cache.match(event.request) || Response.error();
  }));
});
