import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createAccountStore } from '../server/account-store.js';
import { createApplication } from '../server/http-app.js';
import { newAccountData, restoreAccountStudy } from '../src/domain/account-data.js';
import { createStudySession, rateCard, revealAnswer } from '../src/domain/study-session.js';
import { scheduleReview } from '../src/domain/review-schedule.js';
import { localDay } from '../src/domain/preferences.js';
import { browserLibraries, mergeBrowserLibrary } from '../src/storage/browser-import.js';

const password = 'correct horse battery staple';
test('accounts isolate cards, progress and settings across sessions, survive server restart, and invalidate sign-out', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'still-accounts-test-'));
  const path = join(folder, 'accounts.sqlite');
  let store = createAccountStore(path);
  try {
    const alexToken = await store.register('Alex', password, 'Alex');
    const samToken = await store.register('sam', password, 'Sam');
    const alex = store.session(alexToken).user;
    const sam = store.session(samToken).user;
    assert.notEqual(alex.id, sam.id);
    const record = store.load(alex.id);
    record.data.decks[0].cards = [{ id: 'a', question: 'Alex private?', answer: 'Yes' }, { id: 'b', question: 'Next?', answer: 'Next' }];
    const deck = record.data.decks[0];
    const session = rateCard(revealAnswer(createStudySession(record.data.decks, deck.id, record.data.preferences)), 'good');
    deck.cards[0] = scheduleReview(deck.cards[0], 'good');
    record.data.preferences.appearance = 'dark'; record.data.preferences.dailyLimit = 5;
    record.data.preferences.kidsMode = true;
    record.data.study = { day: localDay(), activeDeckId: deck.id, view: 'study', session: revealAnswer(session) };
    store.save(alex.id, record.data, record.revision);
    const otherDevice = await store.login('ALEX', password);
    assert.equal(store.session(otherDevice).user.id, alex.id);
    assert.equal(store.load(alex.id).data.decks[0].cards[0].question, 'Alex private?');
    assert.equal(restoreAccountStudy(store.load(alex.id).data).session.index, 1);
    assert.equal(store.load(sam.id).data.decks[0].cards.length, 0);
    assert.equal(store.load(sam.id).data.preferences.appearance, 'system');
    assert.equal(store.load(sam.id).data.preferences.kidsMode, false);
    assert.throws(() => store.save(alex.id, record.data, 0), /another device/);
    await assert.rejects(store.login('Alex', 'incorrect password'), /incorrect/);
    await assert.rejects(store.register('alex', password), /already taken/);
    store.close(); store = createAccountStore(path);
    assert.equal(store.session(otherDevice).user.id, alex.id);
    assert.equal(store.load(alex.id).data.preferences.dailyLimit, 5);
    assert.equal(store.load(alex.id).data.preferences.kidsMode, true);
    store.logout(otherDevice);
    assert.equal(store.session(otherDevice), null);
    assert.ok(store.session(alexToken)); // Other devices remain signed in.
  } finally { store.close(); await rm(folder, { recursive: true, force: true }); }
});

test('API enforces authentication, ownership, CSRF, payload validation, secure cookies and static-file boundaries', async () => {
  const store = createAccountStore();
  const server = createApplication({ store, root: resolve('.'), origin: 'https://still.example', secureCookies: true });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (path, method = 'GET', value, cookie, csrf, extras = {}) => fetch(base + path, { method, headers: {
    'Content-Type': 'application/json', 'X-Still-Request': '1', Origin: 'https://still.example',
    ...(cookie ? { Cookie: cookie } : {}), ...(csrf ? { 'X-CSRF-Token': csrf } : {}), ...extras
  }, ...(value === undefined ? {} : { body: JSON.stringify(value) }) });
  try {
    assert.equal((await request('/api/data')).status, 401);
    const registration = await request('/api/register', 'POST', { username: 'alex', password });
    const cookie = registration.headers.get('set-cookie').split(';')[0];
    assert.match(registration.headers.get('set-cookie'), /HttpOnly/);
    assert.match(registration.headers.get('set-cookie'), /Secure/);
    assert.match(registration.headers.get('set-cookie'), /SameSite=Lax/);
    const alex = await registration.json();
    const second = await request('/api/register', 'POST', { username: 'sam', password });
    const samCookie = second.headers.get('set-cookie').split(';')[0];
    const sam = await second.json();
    alex.data.decks[0].cards.push({ id: 'private', question: 'Private', answer: 'Alex' });
    const save = await request('/api/data', 'PUT', { data: alex.data, revision: 0, userId: sam.user.id }, cookie, alex.csrf);
    assert.equal(save.status, 200);
    assert.equal((await (await request('/api/data', 'GET', undefined, samCookie)).json()).data.decks[0].cards.length, 0);
    assert.equal((await request('/api/data', 'PUT', { data: alex.data, revision: 1 }, cookie)).status, 403);
    assert.equal((await request('/api/data', 'PUT', { data: alex.data, revision: 1 }, cookie, alex.csrf, { Origin: 'https://attacker.example' })).status, 403);
    assert.equal((await request('/api/data', 'PUT', { data: alex.data, revision: 0 }, cookie, alex.csrf)).status, 409);
    assert.equal((await request('/api/data', 'PUT', { data: {}, revision: 1 }, cookie, alex.csrf)).status, 400);
    assert.equal((await request('/api/login', 'POST', null)).status, 400);
    assert.equal((await request('/api/register', 'POST', { username: 'xx', password: 'short' })).status, 400);
    for (const path of ['/.data/still.sqlite', '/server/account-store.js', '/package.json', '/test/accounts.test.js', '/.git/config']) assert.equal((await request(path)).status, 404);
    assert.equal((await request('/')).status, 200);
    assert.equal((await request('/api/logout', 'POST', {}, cookie, alex.csrf)).status, 200);
    assert.equal((await request('/api/session', 'GET', undefined, cookie)).status, 401);
  } finally { await new Promise(resolve => server.close(resolve)); store.close(); }
});

test('authentication attempts are throttled before password work', async () => {
  const store = createAccountStore();
  const server = createApplication({ store, root: resolve('.'), authAttempts: 2 });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const url = `http://127.0.0.1:${server.address().port}/api/login`;
    const options = { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Still-Request': '1' }, body: '{}' };
    assert.equal((await fetch(url, options)).status, 400);
    assert.equal((await fetch(url, options)).status, 400);
    const blocked = await fetch(url, options);
    assert.equal(blocked.status, 429); assert.ok(blocked.headers.get('retry-after'));
  } finally { await new Promise(resolve => server.close(resolve)); store.close(); }
});

test('legacy data import preserves original data and schedules while avoiding card ID collisions', () => {
  const decks = newAccountData().decks;
  decks[0].cards.push(scheduleReview({ id: 'a', question: 'Saved?', answer: 'Yes' }, 'good'));
  const raw = JSON.stringify({ version: 2, decks });
  const values = new Map([['still.library.v1', raw]]);
  const imports = browserLibraries({ getItem: key => values.get(key) ?? null });
  const account = newAccountData();
  const imported = mergeBrowserLibrary(account, imports[0].data);
  assert.equal(imported.decks.length, 2);
  assert.notEqual(imported.decks[1].id, decks[0].id);
  assert.notEqual(imported.decks[1].cards[0].id, 'a');
  assert.deepEqual(imported.decks[1].cards[0].review, decks[0].cards[0].review);
  assert.equal(values.get('still.library.v1'), raw);
  assert.equal(account.decks[0].cards.length, 0);
  assert.deepEqual(browserLibraries({ getItem: () => null }), []);
});

test('restored sessions honor daily limits and refresh after the local day changes', () => {
  const now = new Date(2026, 9, 19, 12).getTime();
  const data = newAccountData();
  const deck = data.decks[0];
  deck.cards = [{ id: 'a', question: 'A?', answer: 'A.' }, { id: 'b', question: 'B?', answer: 'B.' }];
  data.study = { day: localDay(now), activeDeckId: deck.id, view: 'study', session: revealAnswer(createStudySession(data.decks, deck.id, data.preferences, now)) };
  assert.equal(restoreAccountStudy(data, now).session.revealed, true);
  deck.cards[0] = scheduleReview(deck.cards[0], 'good', now);
  data.preferences.dailyLimit = 1;
  assert.equal(restoreAccountStudy(data, now).session.cardIds.length, 0);
  const tomorrow = new Date(2026, 9, 20, 12).getTime();
  const restored = restoreAccountStudy(data, tomorrow);
  assert.deepEqual(restored.session.cardIds, ['b']);
  assert.equal(restored.session.revealed, false);
});
