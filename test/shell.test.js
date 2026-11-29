import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { createRouter, routeFromHash } from '../src/shell/router.js';
import { createStaticApplication } from '../server/static-app.js';

test('hash routes support home, Learning, legacy flashcards, Test Lab and unknown pages', () => {
  for (const [hash, route] of [['', '/'], ['#/', '/'], ['#/thinking', '/thinking'], ['#/thinking/method/eight-step-decision', '/thinking/method/eight-step-decision'], ['#/thinking/decision/a-saved-decision', '/thinking/decision/a-saved-decision'], ['#/thinking/invalid', '/not-found'], ['#/learning', '/learning'], ['#/flashcards', '/learning'], ['#/lab', '/lab'], ['#/lab/freekick', '/lab/freekick'], ['#/missing', '/not-found']]) {
    assert.equal(routeFromHash(hash), route);
  }
});

test('route transitions are ordered and reject leaving an open draft without remounting', async () => {
  const rendered = []; let allowed = true; let listener;
  const platform = { location: { hash: '#/' }, history: { replaceState(a, b, hash) { platform.location.hash = hash; } },
    addEventListener(type, fn) { listener = fn; }, removeEventListener() {} };
  const router = createRouter({ platform, beforeLeave: () => allowed, render: async route => rendered.push(route) });
  await router.start();
  platform.location.hash = '#/learning'; await listener();
  allowed = false; platform.location.hash = '#/lab'; await listener();
  assert.deepEqual(rendered, ['/', '/learning']); assert.equal(platform.location.hash, '#/learning');
  allowed = true; platform.location.hash = '#/lab'; await listener();
  assert.deepEqual(rendered, ['/', '/learning', '/lab']); router.stop();
});

test('utilities route is available directly', () => {
  assert.equal(routeFromHash('#/utilities'), '/utilities');
});

test('static host serves the whole app under a project subpath without exposing APIs or databases', async () => {
  const server = createStaticApplication({ root: resolve('.'), basePath: '/shiori' });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    for (const path of ['/', '/src/app.js', '/src/modules/learning/learning.js', '/src/shared/storage/database.js', '/styles/shell.css', '/test-lab/freekick.html', '/data/decks.json']) {
      const response = await fetch(origin + '/shiori' + path); assert.equal(response.status, 200, path);
    }
    for (const path of ['/server/account-store.js', '/.data/still.sqlite', '/api/session', '/test/workspace.test.js', '/specification/Shiori%20Project%20Requirements.md']) {
      assert.equal((await fetch(origin + '/shiori' + path)).status, 404, path);
    }
    assert.equal((await fetch(origin + '/src/app.js')).status, 404);
  } finally { await new Promise(resolve => server.close(resolve)); }
});
