import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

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
  assert.deepEqual([...stores.get('aerobic-lab-v10').keys()], ['https://example.test/plan.json']);
});

test('falls back to the cached copy offline, errors when never cached', async () => {
  const online = load();
  await run(online.handlers, req('/app.js'));
  const cached = online.stores.get('aerobic-lab-v10').get('https://example.test/app.js');
  const off = load({ online: false });
  off.stores.set('aerobic-lab-v10', new Map([['https://example.test/app.js', cached]]));
  assert.equal(await run(off.handlers, req('/app.js?x=1')), cached);
  assert.equal(await run(off.handlers, req('/style.css')), 'ERR');
});

test('activate deletes only older aerobic-lab caches', async () => {
  const { handlers, stores } = load({ existing: ['aerobic-lab-v1', 'aerobic-lab-v2', 'aerobic-lab-v10', 'other-app'] });
  let p; handlers.activate({ waitUntil: x => { p = x; } }); await p;
  assert.deepEqual([...stores.keys()].sort(), ['aerobic-lab-v10', 'other-app']);
});

test('every precached file exists', async () => {
  const src = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  const list = [...src.match(/const ASSETS = \[([\s\S]*?)\];/)[1].matchAll(/'\.\/([^']*)'/g)].map(m => m[1] || 'index.html');
  const { existsSync } = await import('node:fs');
  for (const f of list) assert.ok(existsSync(new URL('../' + f, import.meta.url)), f);
});
