// 한 번 연 뒤에는 인터넷 없이도 켜지게 한다.
// 앱 파일은 새 버전을 먼저 찾고, 큰 AI 파일은 저장해 둔 것을 쓴다.
const CACHE = 'coach-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('coach-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || !u.protocol.startsWith('http')) return;
  const big = u.hostname === 'cdn.jsdelivr.net' || u.pathname.includes('/models/');
  if (!big && u.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const load = async () => {
      const r = await fetch(e.request, big ? {} : { cache: 'no-cache' });
      if (r.status === 200 || r.type === 'opaque') e.waitUntil(cache.put(e.request, r.clone()));
      return r;
    };
    if (big) return (await cache.match(e.request)) ?? load();
    try { return await load(); } catch (err) {
      const hit = await cache.match(e.request, { ignoreSearch: true });
      if (hit) return hit;
      throw err;
    }
  })());
});
