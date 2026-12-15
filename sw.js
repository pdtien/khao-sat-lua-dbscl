const CACHE_NAME = 'khao-sat-lua-pwa-v4.5';
const TILE_CACHE_NAME = 'khao-sat-lua-tiles-v1';

const STATIC_ASSETS = [
  './',
  './index.html',
  './styles.css?v=4.5',
  './app.js?v=4.5',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './vendor/leaflet.css',
  './vendor/leaflet.js',
  './vendor/jszip.min.js',
  './vendor/xlsx.full.min.js',
  './vendor/qrcode.min.js',
  './data/region_bounds.js?v=4.5',
  './data/presets_dbscl.js?v=4.5'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS);
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key.startsWith('khao-sat-lua-pwa-') && key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Cache map tiles dynamically for offline field reuse
  if (
    url.hostname.includes('arcgisonline.com') ||
    url.hostname.includes('openstreetmap.org') ||
    url.hostname.includes('basemaps.cartocdn.com')
  ) {
    event.respondWith(
      caches.open(TILE_CACHE_NAME).then((cache) => {
        return cache.match(req).then((cachedResp) => {
          const networkFetch = fetch(req)
            .then((netResp) => {
              if (netResp && (netResp.status === 200 || netResp.type === 'opaque')) {
                cache.put(req, netResp.clone());
              }
              return netResp;
            })
            .catch(() => cachedResp);
          return cachedResp || networkFetch;
        });
      })
    );
    return;
  }

  // Network-first for HTML/JS/CSS so updates appear immediately when online, fallback to cache when offline
  // Trang HTML luôn hỏi lại máy chủ (no-cache), vì GitHub Pages cho trình duyệt giữ bản cũ 10 phút
  // và chỉ lưu một bản cho mỗi trang (bỏ phần ?...), để lúc mất mạng luôn mở bản mới nhất từng tải
  const isPage = req.mode === 'navigate';
  const cacheKey = isPage ? url.origin + url.pathname : req;
  event.respondWith(
    (isPage ? fetch(req, { cache: 'no-cache' }) : fetch(req))
      .then((netResp) => {
        if (netResp && netResp.status === 200 && url.origin === self.location.origin) {
          const respClone = netResp.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(cacheKey, respClone));
        }
        return netResp;
      })
      .catch(() => caches.match(cacheKey))
  );
});
