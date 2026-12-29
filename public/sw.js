const CACHE_NAME = 'chapar-static-v8';
const SHELL_ASSETS = [
  '/',
  '/index.html',
  '/styles.css',
  '/app.js',
  '/manifest.webmanifest',
  '/icons/chapar-icon.svg',
  '/icons/chapar-favicon.svg',
  '/fonts/A_Dastan.ttf',
  '/fonts/IRAN.ttf',
  '/fonts/IRAN_SemiBold.ttf',
  '/fonts/IRAN_Bold.ttf',
  '/fonts/IRAN_Black.ttf',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // برای API شبکه در اولویت است و در صورت قطعی اینترنت، نسخه کش‌شده برمی‌گردد
  if (url.pathname.startsWith('/api/posts') || url.pathname.startsWith('/api/meta')) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // برای دیگر مسیرهای مدیریتی کش نکن
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname === '/setup' ||
    url.pathname === '/run' ||
    url.pathname === '/webhook'
  ) {
    return;
  }

  // دارایی‌های استاتیک: stale-while-revalidate
  event.respondWith(
    caches.match(request).then((cached) => {
      const fetchPromise = fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);
      return cached || fetchPromise;
    })
  );
});
