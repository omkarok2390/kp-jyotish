/* Offline support for the web (iPhone) version of KP ज्योतिष.
 * All app files are cached on first visit; afterwards the app opens from the
 * cache with no internet, and quietly refreshes the cache when online.
 * Bump VERSION on every release so phones pick up the new files.
 * Install and refresh bypass the HTTP cache, so a new version never caches old files. */
const VERSION = 'kp-v3.1';
const FILES = [
  './', './index.html', './style.css', './app.js', './kp-engine.js', './i18n.js', './cities.js',
  './astronomy.browser.min.js', './privacy.html', './manifest.webmanifest',
  './icons/apple-touch-icon.png', './icons/icon-192.png', './icons/icon-512.png',
  './icons/icon-maskable-512.png', './icons/favicon-32.png',
  './fonts/kp-deva-400.woff', './fonts/kp-deva-700.woff', './fonts/kp-latin-400.woff', './fonts/kp-latin-700.woff',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// cache first (works offline), then update the cached copy in the background
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== self.location.origin) return;
  e.respondWith(caches.open(VERSION).then(async (cache) => {
    const hit = await cache.match(e.request, { ignoreSearch: true });
    // 'no-cache' asks the server, so GitHub's 10-minute HTTP cache never serves old files
    const net = fetch(e.request.url, { cache: 'no-cache' }).then((res) => {
      if (res && res.ok) cache.put(e.request, res.clone());
      return res;
    }).catch(() => null);
    if (hit) { e.waitUntil(net); return hit; }
    const res = await net;
    return res || (await cache.match('./index.html')) || Response.error();
  }));
});
