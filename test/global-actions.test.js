import test from 'node:test';
import assert from 'node:assert/strict';
import { createGlobalActionGuard, hasOpenDialog } from '../src/shell/global-actions.js';

test('modal detection includes feature and global dialogs', () => {
  let open = null;
  const document = { querySelector(selector) { assert.equal(selector, 'dialog[open]'); return open; } };
  assert.equal(hasOpenDialog(document), false);
  for (const id of ['settings', 'workspace-backup-dialog', 'pwa-install-dialog']) {
    open = { id }; assert.equal(hasOpenDialog(document), true);
  }
});

test('global actions flush drafts before opening and serialize asynchronous preparation', async () => {
  const events = []; let finish;
  const guard = createGlobalActionGuard({ isBlocked: () => false, flush: () => new Promise(resolve => { finish = resolve; events.push('saving'); }), onStatus: message => events.push(message) });
  const pending = guard.run(() => events.push('opened'));
  assert.equal(guard.busy, true);
  assert.equal(await guard.run(() => events.push('second')), false);
  assert.ok(!events.includes('opened'));
  finish(true);
  assert.equal(await pending, true);
  assert.equal(events.at(-1), 'opened');
  assert.equal(guard.busy, false);
});

test('open dialogs and failed saves prevent global actions without losing retryability', async () => {
  let blocked = true; let saved = false; let opened = 0;
  const guard = createGlobalActionGuard({ isBlocked: () => blocked, flush: () => saved, onStatus() {} });
  assert.equal(await guard.run(() => opened++), false);
  blocked = false;
  assert.equal(await guard.run(() => opened++), false);
  saved = true;
  assert.equal(await guard.run(() => opened++), true);
  assert.equal(opened, 1);
  assert.equal(await guard.run(() => { throw new Error('Storage unavailable'); }), false);
  assert.equal(guard.busy, false);
});
