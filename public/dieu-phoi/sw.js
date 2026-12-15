// Service worker của app Điều phối CEO.
// - Luôn lấy bản mới nhất từ mạng; chỉ dùng bản lưu tạm khi mất mạng.
// - KHÔNG bao giờ lưu tạm dữ liệu /api (việc, cài đặt, từ điển).
const CACHE = 'dieu-phoi-v3';
const SHELL = ['/dieu-phoi/', '/dieu-phoi/app.js', '/dieu-phoi/manifest.webmanifest', '/dieu-phoi/icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !url.pathname.startsWith('/dieu-phoi/')) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('/dieu-phoi/')))
  );
});
