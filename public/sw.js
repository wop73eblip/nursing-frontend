// Service Worker:API 快取策略
//   /rules /users → stale-while-revalidate(cache hit 立即 return,背景 refresh)
//                   這兩個變化慢,立即 return 舊資料影響小,換登入速度
//   /schedule     → network-first(優先 network,失敗才 fallback cache)
//                   預班資料變化頻繁,絕對不能顯示舊的 → 不同其他人剛填好的狀態
// 版本 bump:改這個字串強制 SW 清掉舊 cache
const CACHE_NAME = 'nursing-api-v2';

// stale-while-revalidate 的 path(變化慢的)
const SWR_PATHS = [/\/rules(\?|$)/, /\/users(\?|$)/];
// network-first 的 path(變化快、必須 fresh)
const NETFIRST_PATHS = [/\/schedule(\?|$)/];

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
  const isApiHost = url.hostname.endsWith('.railway.app') || url.hostname === 'localhost';
  if (!isApiHost) return;

  const key = url.pathname + url.search;
  const isSwr = SWR_PATHS.some(p => p.test(key));
  const isNetFirst = NETFIRST_PATHS.some(p => p.test(key));
  if (!isSwr && !isNetFirst) return;

  if (isNetFirst) {
    // network-first:優先 network,失敗才 fallback cache
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const res = await fetch(req);
        if (res && res.ok) cache.put(req, res.clone()).catch(() => {});
        return res;
      } catch (e) {
        const cached = await cache.match(req);
        if (cached) return cached;
        throw e;
      }
    })());
    return;
  }

  // stale-while-revalidate
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(req);
    const refreshPromise = fetch(req).then((res) => {
      if (res && res.ok) cache.put(req, res.clone()).catch(() => {});
      return res;
    }).catch(() => cached);
    return cached || refreshPromise;
  })());
});
