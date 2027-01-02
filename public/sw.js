const CACHE_NAME = 'fermli-shell-v5';
const FONT_CACHE = 'mon-cahier-fonts-v1';
const APP_SHELL = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/icon.svg',
  '/icon-maskable.svg',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
  '/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(
        APP_SHELL.map((url) =>
          cache.add(url).catch(() => {
            // Skip individual optional failures during install
          })
        )
      )
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME && key !== FONT_CACHE)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Never intercept Firebase, Firestore, Google Auth, API calls, or Vite dev source modules
  if (
    url.hostname.includes('firestore.googleapis.com') ||
    url.hostname.includes('identitytoolkit.googleapis.com') ||
    url.hostname.includes('securetoken.googleapis.com') ||
    url.hostname.includes('googleapis.com') ||
    url.hostname.includes('firebaseapp.com') ||
    url.hostname.includes('google.com') ||
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/__/') ||
    url.pathname.startsWith('/src/') ||
    url.pathname.startsWith('/node_modules/') ||
    url.pathname.startsWith('/@')
  ) {
    // Allow Google Fonts CSS to be cached safely for instant offline typography
    if (url.hostname === 'fonts.googleapis.com') {
      event.respondWith(
        caches.open(FONT_CACHE).then(async (cache) => {
          const cached = await cache.match(request);
          const networkPromise = fetch(request)
            .then((res) => {
              if (res && res.ok) cache.put(request, res.clone());
              return res;
            })
            .catch(() => cached);
          return cached || networkPromise;
        })
      );
    }
    return;
  }

  // Cache Google Fonts files (fonts.gstatic.com) cache-first
  if (url.hostname === 'fonts.gstatic.com') {
    event.respondWith(
      caches.open(FONT_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        try {
          const res = await fetch(request);
          if (res && res.ok) cache.put(request, res.clone());
          return res;
        } catch {
          return cached;
        }
      })
    );
    return;
  }

  // Never intercept other gstatic assets (e.g. Auth scripts)
  if (url.hostname.includes('gstatic.com')) return;

  // Navigation requests: fast network race with cached app shell fallback (max 4s wait)
  if (request.mode === 'navigate') {
    event.respondWith(
      new Promise((resolve) => {
        let settled = false;
        const finishWithCache = (rawResponse) => {
          if (settled) return;
          settled = true;
          caches
            .match('/index.html')
            .then((res) => res || caches.match('/'))
            .then((fallback) => resolve(fallback || rawResponse || Response.error()));
        };

        const timer = setTimeout(() => finishWithCache(null), 4000);

        fetch(request)
          .then(async (response) => {
            clearTimeout(timer);
            if (!response || !response.ok) {
              finishWithCache(response);
              return;
            }
            if (url.origin === self.location.origin) {
              const probeCopy = response.clone();
              const cacheCopy = response.clone();
              probeCopy
                .text()
                .then((html) => {
                  if (!html.includes('/@vite/client')) {
                    return caches.open(CACHE_NAME).then((cache) => cache.put('/index.html', cacheCopy));
                  }
                })
                .catch(() => {});
            }
            if (!settled) {
              settled = true;
              resolve(response);
            }
          })
          .catch(() => {
            clearTimeout(timer);
            finishWithCache(null);
          });
      })
    );
    return;
  }

  // Same-origin immutable Vite hashed assets (/assets/*): cache-first for instant opens
  if (url.origin === self.location.origin && url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response && response.ok) {
          cache.put(request, response.clone());
        }
        return response;
      })
    );
    return;
  }

  // Other same-origin static files: stale-while-revalidate
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const networkFetch = fetch(request)
          .then((response) => {
            if (response && response.ok) {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return response;
          })
          .catch(() => cached);
        return cached || networkFetch;
      })
    );
  }
});
