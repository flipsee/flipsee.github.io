import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { buildServiceWorker } from '../scripts/pwa-build.mjs';
import { createStaticApplication } from '../server/static-app.js';

const root = resolve('.');
const worker = (await readFile(resolve(root, 'service-worker.js'), 'utf8')).replace(/\r\n/g, '\n');
const manifest = JSON.parse(await readFile(resolve(root, 'manifest.webmanifest'), 'utf8'));

test('PWA bundle is current and contains all public assets without workspace or server data', async () => {
  const generated = await buildServiceWorker();
  assert.equal(worker, generated.source, 'Run npm run pwa:build and commit service-worker.js with app changes.');
  for (const asset of ['index.html', 'src/modules/learning/learning.js', 'src/modules/thinking/thinking.js', 'src/modules/timers/timers.js', 'styles/timers.css', 'test-lab/freekick.html', 'data/decks.json', 'data/frameworks.json', 'manifest.webmanifest']) assert.ok(generated.assets.includes(asset), asset);
  assert.ok(generated.assets.every(asset => !/^(?:server|test|specification|\.data|\.git)\//.test(asset)));
});

test('offline revisions are identical on Windows and Linux checkouts', async () => {
  const withEndings = ending => async (file, encoding) => {
    const bytes = await readFile(file);
    if (file.endsWith('.png')) return bytes;
    const text = bytes.toString('utf8').replace(/\r\n/g, '\n').replace(/\n/g, ending);
    return encoding ? text : Buffer.from(text);
  };
  const linux = await buildServiceWorker({ read: withEndings('\n') });
  const windows = await buildServiceWorker({ read: withEndings('\r\n') });
  assert.equal(windows.version, linux.version);
  assert.equal(windows.source, linux.source);
});

test('manifest and icons support installation at the domain root and a project subpath', async () => {
  assert.equal(manifest.display, 'standalone');
  for (const base of ['https://flipsee.github.io/', 'https://example.com/shiori/']) {
    assert.equal(new URL(manifest.scope, base).href, base);
    assert.equal(new URL(manifest.start_url, base).href, base + '#/');
    for (const shortcut of manifest.shortcuts) assert.ok(new URL(shortcut.url, base).href.startsWith(base + '#/'));
  }
  for (const icon of manifest.icons) {
    const bytes = await readFile(resolve(root, icon.src));
    assert.equal(bytes.subarray(1, 4).toString(), 'PNG');
    const [width, height] = icon.sizes.split('x').map(Number);
    assert.equal(bytes.readUInt32BE(16), width); assert.equal(bytes.readUInt32BE(20), height);
  }
  assert.ok(manifest.icons.some(icon => icon.sizes === '192x192'));
  assert.ok(manifest.icons.some(icon => icon.sizes === '512x512' && icon.purpose === 'maskable'));
});

function harness({ base = 'https://example.com/shiori/', failInstall = false } = {}) {
  const handlers = {}; const stored = new Map(); const network = []; let claimed = false;
  const cacheFor = name => {
    if (!stored.has(name)) stored.set(name, new Map());
    const entries = stored.get(name);
    return { async addAll(requests) { for (const request of requests) { if (failInstall) throw new Error('Network lost'); entries.set(request.url, new Response('cached:' + request.url)); } }, async match(url) { return entries.get(url)?.clone(); } };
  };
  runInNewContext(worker, {
    self: { location: { href: base + 'service-worker.js' }, clients: { async claim() { claimed = true; } }, addEventListener(type, callback) { handlers[type] = callback; } },
    caches: { async open(name) { return cacheFor(name); }, async keys() { return [...stored.keys()]; }, async delete(name) { return stored.delete(name); } },
    URL, Request, fetch: async request => { network.push(request.url); return new Response('network'); }
  });
  return { stored, network, get claimed() { return claimed; }, async lifecycle(type) { let pending; handlers[type]({ waitUntil(value) { pending = value; } }); await pending; }, async request(path, { method = 'GET', mode = 'cors' } = {}) {
    let pending; handlers.fetch({ request: { url: new URL(path, base).href, method, mode }, respondWith(value) { pending = value; } });
    return pending ? await pending : null;
  } };
}

test('worker serves only its bundled assets and homepage offline; private and foreign requests bypass it', async () => {
  const app = harness(); await app.lifecycle('install');
  assert.match(await (await app.request('src/modules/timers/timers.js')).text(), /^cached:/);
  assert.match(await (await app.request('./?source=shortcut', { mode: 'navigate' })).text(), /index\.html$/);
  for (const path of ['api/session', '.data/still.sqlite', 'missing.js', 'src/app.js?private=value', '../another-app/', 'https://other.example/src/app.js']) assert.equal(await app.request(path), null, path);
  assert.equal(await app.request('index.html', { method: 'POST' }), null);
  assert.equal(app.network.length, 0);
});

test('failed installation preserves the previous offline app and activation cleans only this scope', async () => {
  const app = harness({ failInstall: true });
  const old = 'shiori-pwa:https://example.com/shiori/:previous';
  app.stored.set(old, new Map());
  await assert.rejects(app.lifecycle('install'), /Network lost/);
  assert.deepEqual([...app.stored.keys()], [old]);
  const next = harness(); next.stored.set(old, new Map()); next.stored.set('shiori-pwa:https://example.com/another/:old', new Map()); next.stored.set('unrelated-cache', new Map());
  await next.lifecycle('install'); await next.lifecycle('activate');
  assert.equal(next.claimed, true); assert.equal(next.stored.has(old), false);
  assert.equal(next.stored.has('shiori-pwa:https://example.com/another/:old'), true); assert.equal(next.stored.has('unrelated-cache'), true);
});

test('static host serves the manifest, complete offline bundle and icons with appropriate MIME types', async () => {
  for (const basePath of ['', '/shiori']) {
    const server = createStaticApplication({ root, basePath });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const origin = `http://127.0.0.1:${server.address().port}${basePath}/`;
    try {
      const generated = await buildServiceWorker();
      for (const asset of [...generated.assets, 'service-worker.js']) assert.equal((await fetch(new URL(asset, origin))).status, 200, asset);
      assert.match((await fetch(origin + 'manifest.webmanifest')).headers.get('content-type'), /application\/manifest\+json/);
      assert.equal((await fetch(origin + 'icons/shiori-192.png')).headers.get('content-type'), 'image/png');
      assert.match((await fetch(origin + 'service-worker.js')).headers.get('content-type'), /javascript/);
      for (const path of ['.data/still.sqlite', 'server/account-store.js', 'scripts/pwa-build.mjs']) assert.equal((await fetch(origin + path)).status, 404);
    } finally { await new Promise(resolve => server.close(resolve)); }
  }
});
