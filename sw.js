/* Card Forge service worker: offline-first shell. */

const CACHE_VERSION = 'card-forge-v13';
const CORE_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './manifest.webmanifest',
  './js/app.js',
  './js/render.js',
  './js/db.js',
  './js/utils.js',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-512.png',
  './icons/apple-touch-icon.png',
  './assets/bg.png',
  './assets/bg_2.png',
  './assets/bg_3.png',
  './assets/skill.png',
  './assets/skill_2.png',
  './assets/skill_3.png',
  './assets/skill_bg.png',
  './assets/unique.png',
  './assets/unique_2.png',
  './assets/unique_3.png',
  './assets/unique_bg.png',
  './assets/header_overlay_sr.png',
  './assets/header_overlay_ssr.png',
  './assets/header_overlay_ur.png',
  './assets/stats_overlay_sr.png',
  './assets/stats_overlay_ssr.png',
  './assets/stats_overlay_ur.png',
  './assets/fonts/Font1.ttf',
  './assets/fonts/Number.otf',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then((cache) => cache.addAll(CORE_ASSETS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_VERSION).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE_VERSION).then((cache) => cache.put('./index.html', copy)).catch(() => {});
          return response;
        })
        .catch(() => caches.match('./index.html').then((cached) => cached || caches.match('./'))),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => cached);
      return cached || network;
    }),
  );
});
