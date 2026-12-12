// Service Worker:stale-while-revalidate 快取 /rules /users /schedule
// 第一次登入:走 network,把回應存入 cache
// 第二次登入:cache hit 立即 return(0ms),背景 refresh cache 供下次用
// 版本 bump:改這個字串強制 SW 清掉舊 cache
const CACHE_NAME = 'nursing-api-v1';

// 只攔截這些 Railway API GET 請求(pathname ending)
const CACHE_PATHS = [/\/rules(\?|$)/, /\/users(\?|$)/, /\/schedule(\?|$)/];

self.addEventListener('install', (event) => {
  // 立刻 activate,不等舊 SW 結束(避免首次部署要關全部 tab 才生效)
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // 清掉舊版本 cache
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // 只攔截:cross-origin 到 Railway/*.up.railway.app 或 localhost backend,且 path 符合
  const isApiHost = url.hostname.endsWith('.railway.app') || url.hostname === 'localhost';
  if (!isApiHost) return;
  if (!CACHE_PATHS.some(p => p.test(url.pathname + url.search))) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(req);
    // 背景 refresh:不阻塞回應,拿到新 response 就塞回 cache
    const refreshPromise = fetch(req).then((res) => {
      // 只快取成功回應(200),失敗/4xx/5xx 不污染 cache
      if (res && res.ok) {
        cache.put(req, res.clone()).catch(() => {});
      }
      return res;
    }).catch(() => cached);  // 網路失敗時退回 cache

    // 有 cache 立刻回(stale),否則等 network
    return cached || refreshPromise;
  })());
});
