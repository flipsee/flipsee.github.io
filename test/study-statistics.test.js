import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createAccountStore } from '../server/account-store.js';
import { createApplication } from '../server/http-app.js';
import { DatabaseSync } from 'node:sqlite';
import { newAccountData } from '../src/domain/account-data.js';
import { createCard } from '../src/domain/library.js';
import { createSession, revealAnswer, rateCard } from '../src/domain/study-session.js';
import { scheduleReview } from '../src/domain/review-schedule.js';
import { localDay } from '../src/domain/preferences.js';
import { calendarDay, studySummary, studyActivity, upcomingWorkload, shiftedDay } from '../src/domain/study-statistics.js';
import { renderStatistics, connectStudyStatistics } from '../src/ui/study-statistics.js';

const day = (date, total = 1, repeatTotal = 1, repeatGood = 1) => ({ day: date, total, good: repeatGood, okay: 0, again: total - repeatGood, repeatTotal, repeatGood });
const password = 'a sufficiently long password';

function prepareReview(store, userId, rating, reviewedAt, timezoneOffset = -480) {
  const record = store.load(userId); const data = record.data;
  const deck = data.decks[0];
  if (!deck.cards.length) deck.cards.push(createCard('A private question?', 'Answer', 'card'));
  const card = deck.cards[0];
  data.study = { activeDeckId: deck.id, view: 'study', day: localDay(reviewedAt), session: revealAnswer(createSession([card])) };
  store.save(userId, data, record.revision);
  const next = structuredClone(data);
  next.decks[0].cards[0] = scheduleReview(card, rating, reviewedAt, data.preferences.review);
  next.study.session = rateCard(data.study.session, rating);
  return { data: next, revision: record.revision + 1, event: { deckId: deck.id, cardId: card.id, rating, reviewedAt, timezoneOffset } };
}

test('retention excludes initial reviews and periods do not limit all-time streaks', () => {
  const now = new Date(2026, 2, 2, 12).getTime();
  const daily = [day('2026-02-26'), day('2026-02-27'), day('2026-02-28'), day('2026-03-01', 4, 3, 2), day('2026-03-02', 2, 0, 0)];
  const summary = studySummary(daily, now, 2);
  assert.equal(summary.total, 6);
  assert.equal(summary.today, 2);
  assert.equal(summary.retention, 2 / 3);
  assert.equal(summary.currentStreak, 5);
  assert.equal(summary.longestStreak, 5);
  assert.equal(studySummary([], now).retention, null);
  assert.equal(studySummary([], now).currentStreak, 0);
  const next = shiftedDay(now, 1) + 12 * 3600000;
  assert.equal(studySummary(daily, next).currentStreak, 5);
  assert.equal(studySummary(daily, shiftedDay(now, 2)).currentStreak, 0);
  assert.equal(studyActivity(daily, now).length, 14);
  assert.equal(studyActivity(daily, now).at(-1).total, 2);
  assert.equal(studyActivity(daily, now)[0].total, 0);
  const leap = [day('2024-02-28'), day('2024-02-29'), day('2024-03-01')];
  assert.equal(studySummary(leap, new Date(2024, 2, 1, 12).getTime()).currentStreak, 3);
});

test('workload groups overdue, new and future cards by calendar day at exact boundaries', () => {
  const now = new Date(2026, 11, 31, 12).getTime();
  const decks = [{ cards: [{}, { review: { dueAt: shiftedDay(now, -1) } }, { review: { dueAt: now } },
    { review: { dueAt: shiftedDay(now, 1) - 1 } }, { review: { dueAt: shiftedDay(now, 1) } },
    { review: { dueAt: shiftedDay(now, 14) } }] }];
  const result = upcomingWorkload(decks, now);
  assert.equal(result.dueNow, 3);
  assert.equal(result.newCards, 1);
  assert.equal(result.overdue, 1);
  assert.equal(result.laterToday, 1);
  assert.deepEqual(result.days[0], { day: '2026-12-31', count: 4 });
  assert.deepEqual(result.days[1], { day: '2027-01-01', count: 1 });
  assert.equal(result.days.reduce((sum, value) => sum + value.count, 0), 5);
  assert.equal(upcomingWorkload([], now).dueNow, 0);
  // Calendar arithmetic also crosses DST transitions without assuming 24-hour days.
  const previousTimezone = process.env.TZ;
  try {
    process.env.TZ = 'America/New_York';
    const spring = new Date(2026, 2, 8, 12).getTime();
    const future = [{ cards: [{ review: { dueAt: shiftedDay(spring, 1) } }] }];
    assert.equal(upcomingWorkload(future, spring).days[1].count, 1);
    assert.equal(calendarDay(shiftedDay(spring, -1)), '2026-03-07');
  } finally { if (previousTimezone === undefined) delete process.env.TZ; else process.env.TZ = previousTimezone; }
});

test('history saves atomically, rejects duplicate and invalid events, and survives deletion and restart', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'still-statistics-'));
  const path = join(directory, 'statistics.sqlite'); let store = createAccountStore(path);
  try {
    const token = await store.register('alex', password);
    const userId = store.session(token).user.id;
    const sam = store.session(await store.register('sam', password)).user.id;
    const now = Date.UTC(2026, 9, 20, 17); // Next day in Singapore.
    let review = prepareReview(store, userId, 'good', now);
    const previous = store.load(userId);
    assert.equal(store.statistics(userId).history.length, 0);
    assert.throws(() => store.save(userId, review.data, review.revision, { ...review.event, rating: 'again' }), /could not be recorded/);
    assert.deepEqual(store.load(userId), previous);
    assert.equal(store.statistics(userId).history.length, 0);
    store.save(userId, review.data, review.revision, review.event);
    assert.throws(() => store.save(userId, review.data, review.revision, review.event), /another device/);
    let stats = store.statistics(userId);
    assert.equal(stats.history.length, 1);
    assert.equal(stats.history[0].day, '2026-10-21');
    assert.equal(stats.daily[0].repeatTotal, 0);
    const startedAt = stats.startedAt;
    review = prepareReview(store, userId, 'okay', now + 86400000);
    store.save(userId, review.data, review.revision, review.event);
    review = prepareReview(store, userId, 'good', now + 2 * 86400000);
    store.save(userId, review.data, review.revision, review.event);
    stats = store.statistics(userId);
    assert.equal(stats.history.length, 3);
    assert.equal(stats.daily.reduce((sum, item) => sum + item.repeatTotal, 0), 2);
    assert.equal(stats.daily.reduce((sum, item) => sum + item.repeatGood, 0), 1);
    assert.equal(store.statistics(sam).history.length, 0);
    assert.equal(store.statistics(sam, { deckId: review.event.deckId }).daily.length, 0);
    assert.equal(store.statistics(userId, { deckId: 'not-a-deck' }).history.length, 0);
    const deletion = store.load(userId); deletion.data.decks[0].cards = []; deletion.data.decks[0].name = 'Renamed'; deletion.data.study = null;
    store.save(userId, deletion.data, deletion.revision);
    assert.equal(store.statistics(userId).history[0].question, 'A private question?');
    assert.equal(store.statistics(userId).history[0].deckName, 'My first deck');
    assert.equal(store.statistics(userId).workload[0].cards.length, 0);
    store.close(); store = createAccountStore(path);
    assert.equal(store.statistics(userId).history.length, 3);
    assert.equal(store.statistics(userId).startedAt, startedAt);
  } finally { store.close(); await rm(directory, { recursive: true, force: true }); }
});

test('review history pagination and deck scopes do not lose or duplicate reviews', async () => {
  const store = createAccountStore();
  try {
    const userId = store.session(await store.register('pager', password)).user.id;
    const now = Date.now();
    for (let index = 0; index < 55; index++) {
      const review = prepareReview(store, userId, index % 2 ? 'again' : 'good', now + index);
      store.save(userId, review.data, review.revision, review.event);
    }
    const first = store.statistics(userId);
    const second = store.statistics(userId, { before: first.nextCursor });
    assert.equal(first.history.length, 50); assert.equal(second.history.length, 5);
    assert.equal(second.nextCursor, null);
    assert.equal(new Set([...first.history, ...second.history].map(event => event.id)).size, 55);
    assert.equal(second.daily[0].total, 55);
    assert.equal(store.statistics(userId, { deckId: first.history[0].deckId }).history.length, 50);
    for (const options of [{ before: NaN }, { before: -1 }, { before: 1.5 }, { deckId: '' }]) assert.throws(() => store.statistics(userId, options), /Invalid statistics/);
  } finally { store.close(); }
});

test('existing databases gain statistics tracking without changing cards or fabricating history', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'still-statistics-upgrade-'));
  const path = join(directory, 'legacy.sqlite');
  const data = newAccountData();
  data.decks[0].cards = [scheduleReview(createCard('Legacy question?', 'Answer'), 'good', Date.now() - 86400000)];
  let store;
  try {
    const legacy = new DatabaseSync(path);
    try {
      legacy.exec(`CREATE TABLE users (id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, name TEXT NOT NULL, salt TEXT NOT NULL, password_hash TEXT NOT NULL);
        CREATE TABLE account_data (user_id TEXT PRIMARY KEY REFERENCES users(id), revision INTEGER NOT NULL, data TEXT NOT NULL);`);
      legacy.prepare('INSERT INTO users VALUES (?, ?, ?, ?, ?)').run('legacy-user', 'legacy', 'Legacy', 'unused', 'unused');
      legacy.prepare('INSERT INTO account_data VALUES (?, ?, ?)').run('legacy-user', 7, JSON.stringify(data));
    } finally { legacy.close(); }
    const startedBefore = Date.now();
    store = createAccountStore(path);
    const loaded = store.load('legacy-user');
    const { gamification, ...savedData } = loaded.data;
    assert.deepEqual({ revision: loaded.revision, data: savedData }, { revision: 7, data });
    assert.equal(gamification.points, 0);
    const result = store.statistics('legacy-user');
    assert.ok(result.startedAt >= startedBefore);
    assert.deepEqual(result.history, []);
    assert.deepEqual(result.daily, []);
    assert.equal(result.workload[0].cards[0].review.dueAt, data.decks[0].cards[0].review.dueAt);
  } finally { store?.close(); await rm(directory, { recursive: true, force: true }); }
});

test('statistics API authenticates users, validates filters and records only committed rating events', async () => {
  const store = createAccountStore();
  const server = createApplication({ store, root: resolve('.') });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (path, method = 'GET', body, cookie, csrf) => fetch(base + path, { method, headers: {
    'Content-Type': 'application/json', 'X-Still-Request': '1', ...(cookie ? { Cookie: cookie } : {}), ...(csrf ? { 'X-CSRF-Token': csrf } : {})
  }, ...(body ? { body: JSON.stringify(body) } : {}) });
  try {
    assert.equal((await request('/api/statistics')).status, 401);
    const registration = await request('/api/register', 'POST', { username: 'statsapi', password });
    const account = await registration.json(); const cookie = registration.headers.get('set-cookie').split(';')[0];
    const review = prepareReview(store, account.user.id, 'good', Date.now());
    delete review.data.decks[0].cards[0].review.recentRatings;
    const savedReview = await request('/api/data', 'PUT', { data: review.data, revision: review.revision, reviewEvent: review.event }, cookie, account.csrf);
    assert.equal(savedReview.status, 200);
    assert.deepEqual((await savedReview.json()).data.decks[0].cards[0].review.recentRatings, ['good']);
    const response = await request('/api/statistics', 'GET', null, cookie);
    assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal((await response.json()).history.length, 1);
    assert.equal((await request('/api/data', 'PUT', { data: review.data, revision: review.revision, reviewEvent: review.event }, cookie, account.csrf)).status, 409);
    assert.equal((await request('/api/statistics?before=invalid', 'GET', null, cookie)).status, 400);
    const other = await request('/api/register', 'POST', { username: 'another', password });
    const otherCookie = other.headers.get('set-cookie').split(';')[0];
    const isolated = await request(`/api/statistics?userId=${account.user.id}&deckId=${review.event.deckId}`, 'GET', null, otherCookie);
    assert.deepEqual((await isolated.json()).history, []);
  } finally { await new Promise(resolve => server.close(resolve)); store.close(); }
});

function elementsForStatistics() {
  return new Map([...readFileSync(new URL('../index.html', import.meta.url), 'utf8').matchAll(/id="([^"]+)"/g)].map(([, id]) => [id, {
    listeners: {}, addEventListener(type, fn) { this.listeners[type] = fn; },
    showModal() { this.open = true; }, close() { this.open = false; this.listeners.close?.(); }
  }]));
}

test('statistics renders escaped history, empty states and the correct retention definition', () => {
  const previous = globalThis.document; const elements = elementsForStatistics();
  globalThis.document = { getElementById: id => elements.get(id) };
  const now = new Date(2026, 9, 20, 12).getTime();
  const result = { startedAt: now, daily: [day(calendarDay(now), 4, 2, 1)], workload: [{ cards: [{}] }],
    history: [{ reviewedAt: now, deckName: '<script>bad</script>', question: '<img onerror=bad>', rating: 'good', isNew: 1 }] };
  try {
    renderStatistics(result, 30, now);
    assert.equal(elements.get('stats-retention').textContent, '50%');
    assert.equal(elements.get('stats-due').textContent, 1);
    assert.match(elements.get('stats-history').innerHTML, /&lt;img onerror=bad&gt;/);
    assert.doesNotMatch(elements.get('stats-history').innerHTML, /<script>/);
    renderStatistics({ ...result, daily: [], workload: [], history: [] }, 30, now);
    assert.equal(elements.get('stats-retention').textContent, '—');
    assert.match(elements.get('stats-history').innerHTML, /No recorded reviews/);
  } finally { globalThis.document = previous; }
});

test('statistics UI filters and paginates, clears private content, and ignores late responses', async () => {
  const previous = globalThis.document; const elements = elementsForStatistics();
  globalThis.document = { getElementById: id => elements.get(id) };
  const $ = id => elements.get(id);
  const result = { startedAt: Date.now(), daily: [], workload: [], history: [], nextCursor: 42 };
  let state = { decks: [{ id: 'deck', name: '<Private>' }] }; let pending; let failure; let expired = false;
  const filters = [];
  try {
    connectStudyStatistics({ getState: () => state, stopSpeech() {}, onUnauthorized() { expired = true; }, api: {
      statistics: async query => { filters.push(query); if (failure) throw failure; return pending || structuredClone(result); }
    } });
    await $('open-statistics').listeners.click();
    assert.equal($('statistics').open, true);
    assert.match($('stats-scope').innerHTML, /&lt;Private&gt;/);
    await $('stats-older').listeners.click();
    assert.equal(filters.at(-1).before, 42);
    await $('stats-newer').listeners.click();
    assert.equal(filters.at(-1).before, undefined);
    $('stats-scope').value = 'deck'; await $('stats-scope').listeners.change();
    assert.equal(filters.at(-1).deckId, 'deck');
    failure = new Error('Offline'); await $('stats-refresh').listeners.click();
    assert.equal($('stats-error').textContent, 'Offline');
    assert.equal($('stats-refresh').disabled, false);
    failure = null;
    let finish; pending = new Promise(resolve => { finish = resolve; });
    const loading = $('stats-refresh').listeners.click();
    $('close-statistics').listeners.click(); finish(result); await loading;
    assert.equal($('stats-history').innerHTML, '');
    assert.equal($('stats-scope').innerHTML, '');
    pending = null; failure = Object.assign(new Error('Sign in'), { status: 401 });
    await $('open-statistics').listeners.click(); assert.equal(expired, true);
    state = null;
  } finally { globalThis.document = previous; }
});
