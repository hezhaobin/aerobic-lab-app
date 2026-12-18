// Bump VERSION whenever any cached file changes; old caches are deleted on activate.
const VERSION = 3;
const CACHE_PREFIX = 'aerobic-lab-';
const CACHE = `${CACHE_PREFIX}v${VERSION}`;
const ASSETS = [
  './', './index.html', './style.css', './app.js', './fit.js',
  './lib/util.js', './lib/plan.js', './lib/state.js', './lib/db.js', './lib/exports.js', './lib/views.js',
  './plan.json', './manifest.json', './icon-192.png', './icon-512.png',
];
// Only these paths are ever cached, so the cache cannot grow beyond the shell.
const KNOWN = new Set(ASSETS.map(a => new URL(a, self.registration.scope).pathname));

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS))));

self.addEventListener('activate', e => e.waitUntil(
  caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith(CACHE_PREFIX) && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()),
));

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !KNOWN.has(url.pathname)) return;
  const key = url.origin + url.pathname; // ignore query strings so ?x=1 variants share one entry
  e.respondWith(
    fetch(e.request)
      .then(r => {
        if (r.ok) {
          const copy = r.clone();
          caches.open(CACHE).then(c => c.put(key, copy));
        }
        return r;
      })
      .catch(async () => (await (await caches.open(CACHE)).match(key)) || Response.error()),
  );
});
