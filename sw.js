// Bump VERSION and set RELEASED (the date) whenever any cached file changes; old caches are deleted
// on activate. The page reads both back from the cache name to show the installed app version.
const VERSION = 18;
const RELEASED = '2026-12-31';
const CACHE_PREFIX = 'aerobic-lab-';
const CACHE = `${CACHE_PREFIX}v${VERSION}-${RELEASED}`;
const ASSETS = [
  './', './index.html', './style.css', './app.js', './fit.js',
  './lib/util.js', './lib/plan.js', './lib/state.js', './lib/db.js', './lib/exports.js', './lib/views.js', './lib/runs.js', './lib/testmetrics.js', './lib/scales.js',
  './plan.json', './manifest.json', './icon-192.png', './icon-512.png',
];
// Only these paths are ever cached, so the cache cannot grow beyond the shell.
const KNOWN = new Set(ASSETS.map(a => new URL(a, self.registration.scope).pathname));

// skipWaiting: a new worker takes over as soon as it installs instead of waiting for every tab to close.
self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(ASSETS.map(a => new Request(a, { cache: 'reload' })))).then(() => self.skipWaiting()),
));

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
    // no-cache = always revalidate with the server (cheap 304), so Pages' 10-minute max-age cannot serve stale code
    fetch(e.request, { cache: 'no-cache' })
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
