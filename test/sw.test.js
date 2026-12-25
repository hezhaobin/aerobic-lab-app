import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { appVersion, versionLabel } from '../lib/util.js';

// The current cache name, as sw.js builds it from VERSION and RELEASED.
const SRC = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
const CUR = `aerobic-lab-v${/const VERSION = (\d+);/.exec(SRC)[1]}-${/const RELEASED = '([\d-]+)';/.exec(SRC)[1]}`;

// Run sw.js against a minimal fake service-worker environment.
function load({ online = true, existing = [] } = {}) {
  const handlers = {}, stores = new Map(existing.map(n => [n, new Map()]));
  const caches = {
    keys: async () => [...stores.keys()],
    delete: async k => stores.delete(k),
    open: async n => {
      if (!stores.has(n)) stores.set(n, new Map());
      const m = stores.get(n);
      return { addAll: async () => {}, put: async (k, r) => { m.set(k, r); }, match: async k => m.get(k) };
    },
  };
  const origin = 'https://example.test';
  const ctx = {
    self: { registration: { scope: origin + '/' }, addEventListener: (t, f) => { handlers[t] = f; }, clients: { claim: async () => {} } },
    location: { origin }, caches, URL, Response: class { static error() { return 'ERR'; } },
    fetch: async (_r, opts) => { ctx.lastFetchOpts = opts; return online ? { ok: true, clone() { return 'copy'; } } : Promise.reject(new TypeError('offline')); },
  };
  vm.runInNewContext(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'), ctx);
  return { handlers, stores, ctx };
}
const req = (path, method = 'GET', origin = 'https://example.test') => ({ url: origin + path, method });
async function run(h, request) {
  let promise = null;
  h.fetch({ request, respondWith: p => { promise = p; } });
  return promise && (await promise);
}

test('only known shell files are intercepted and cached', async () => {
  const { handlers, stores, ctx } = load();
  assert.equal(await run(handlers, req('/random/thing.json')), null);
  assert.equal(await run(handlers, req('/plan.json', 'POST')), null);
  assert.equal(await run(handlers, req('/plan.json', 'GET', 'https://other.test')), null);
  await run(handlers, req('/plan.json?cache=1'));
  assert.equal(ctx.lastFetchOpts.cache, 'no-cache');
  await run(handlers, req('/plan.json?cache=2'));
  assert.deepEqual([...stores.get(CUR).keys()], ['https://example.test/plan.json']);
});

test('falls back to the cached copy offline, errors when never cached', async () => {
  const online = load();
  await run(online.handlers, req('/app.js'));
  const cached = online.stores.get(CUR).get('https://example.test/app.js');
  const off = load({ online: false });
  off.stores.set(CUR, new Map([['https://example.test/app.js', cached]]));
  assert.equal(await run(off.handlers, req('/app.js?x=1')), cached);
  assert.equal(await run(off.handlers, req('/style.css')), 'ERR');
});

test('activate deletes only older aerobic-lab caches', async () => {
  const { handlers, stores } = load({ existing: ['aerobic-lab-v1', 'aerobic-lab-v2', CUR, 'other-app'] });
  let p; handlers.activate({ waitUntil: x => { p = x; } }); await p;
  assert.deepEqual([...stores.keys()].sort(), [CUR, 'other-app']);
});

test('every precached file exists', async () => {
  const src = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  const list = [...src.match(/const ASSETS = \[([\s\S]*?)\];/)[1].matchAll(/'\.\/([^']*)'/g)].map(m => m[1] || 'index.html');
  const { existsSync } = await import('node:fs');
  for (const f of list) assert.ok(existsSync(new URL('../' + f, import.meta.url)), f);
});

test('cache name carries version and release date, and the page reads them back', () => {
  assert.match(CUR, /^aerobic-lab-v\d+-\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(appVersion(['other-app', 'aerobic-lab-v11', 'aerobic-lab-v12-2026-12-25']), { version: 12, released: '2026-12-25' });
  assert.deepEqual(appVersion(['aerobic-lab-v11']), { version: 11, released: null });
  assert.equal(appVersion(['other-app']), null);
  assert.equal(versionLabel({ version: 12, released: '2026-12-25' }, { plan_id: 'aerobic-2026-12', version: 3 }),
    'App v12 · updated 2026-12-25 · Plan aerobic-2026-12 v3');
  assert.equal(versionLabel(null, null), 'App: no offline copy installed');
});
