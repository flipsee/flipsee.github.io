import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGamificationStore } from '../server/gamification.js';
import { createAccountStore } from '../server/account-store.js';
import { newAccountData, validateAccountData, restoreAccountStudy } from '../src/domain/account-data.js';
import { DEFAULT_PREFERENCES, validatePreferences } from '../src/domain/preferences.js';
import { createCard } from '../src/domain/library.js';
import { createStudySession, rateCard, revealAnswer } from '../src/domain/study-session.js';
import { exportDeckFile, readDeckFile } from '../src/storage/deck-transfer.js';
import { renderGamification } from '../src/ui/gamification.js';
import { scheduleReview } from '../src/domain/review-schedule.js';

function start(data, mode = 'short') {
  data.study = { activeDeckId: data.decks[0].id, day: '2026-10-20', view: 'study', timezoneOffset: -480,
    session: createStudySession(data.decks, data.decks[0].id, data.preferences, Date.now(), Math.random, { mode, tags: [], ...(mode === 'short' ? { cardLimit: 3 } : {}) }) };
  return data;
}
function library() {
  const data = newAccountData();
  data.decks[0].cards = [createCard('One?', '1'), createCard('Two?', '2'), createCard('Three?', '3')];
  return data;
}

test('rewards persist across devices/restarts, ignore forged totals, and never duplicate on retry or import', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'still-rewards-'));
  const path = join(directory, 'rewards.sqlite');
  let store = createAccountStore(path);
  try {
    const userId = store.session(await store.register('rewards', 'a sufficiently long password')).user.id;
    const other = store.session(await store.register('another', 'a sufficiently long password')).user.id;
    let result = store.save(userId, start(library()), 0);
    const save = data => { result = store.save(userId, data, result.revision); };
    for (let i = 0; i < 3; i++) {
      let data = structuredClone(result.data);
      data.study.session = revealAnswer(data.study.session); save(data);
      data = structuredClone(result.data);
      data.study.session = rateCard(data.study.session, 'again');
      data.gamification = { points: 100000, badges: [] };
      const staleRevision = result.revision;
      save(data);
      assert.throws(() => store.save(userId, structuredClone(data), staleRevision), /another device/);
      assert.equal(result.data.gamification.points, i === 2 ? 10 : 0);
    }
    assert.equal(result.data.gamification.sessionReward, 10);
    assert.equal(result.data.gamification.todayShortSessions, 1);
    assert.equal(result.data.gamification.badges.find(badge => badge.id === 'effort').earned, true);
    assert.equal(store.statistics(userId).history.length, 0, 'Practice rewards do not alter scheduled-review statistics.');
    const resting = structuredClone(result.data); resting.study.resting = true; save(resting);
    store.close(); store = createAccountStore(path);
    assert.equal(store.load(userId).data.study.resting, true);
    assert.equal(restoreAccountStudy(store.load(userId).data, Date.now() + 86400_000).resting, true);
    assert.equal(store.load(userId).data.gamification.points, 10, 'Finishing for now never awards a second reward.');
    const before = structuredClone(result.data.gamification);
    save(structuredClone(result.data));
    assert.deepEqual(result.data.gamification, before);
    assert.equal(store.load(other).data.gamification.points, 0);
    for (const format of ['json', 'csv']) {
      const file = exportDeckFile(result.data.decks, format);
      assert.ok(!file.text.includes('gamification'));
      if (format === 'json') {
        const forged = JSON.parse(file.text);
        forged.gamification = { points: 99999, sessions: 99999 };
        forged.preferences = { dailySessionGoal: 5 };
        file.text = JSON.stringify(forged);
      }
      const data = structuredClone(result.data);
      data.decks.push(...readDeckFile(file.text, format));
      save(data);
      assert.deepEqual(result.data.gamification, before);
      assert.equal(result.data.preferences.dailySessionGoal, 1);
    }
    const invalid = structuredClone(result.data); invalid.study.session.index = 99;
    assert.throws(() => store.save(userId, invalid, result.revision), /invalid study/);
    assert.equal(store.load(userId).data.gamification.points, 10);
    const data = structuredClone(result.data);
    data.decks[0].cards = []; data.study = null; save(data);
    assert.equal(result.data.gamification.points, 10, 'Deck deletion keeps earned rewards.');
    store.close(); store = createAccountStore(path);
    assert.equal(store.load(userId).data.gamification.points, 10);
    assert.equal(store.load(userId).data.gamification.badges[0].earned, true);
  } finally { store.close(); await rm(directory, { recursive: true, force: true }); }
});

test('server tracks each rating, rejects skipped or pre-completed queues, and handles local days without streak penalties', () => {
  const db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE users(id TEXT PRIMARY KEY); INSERT INTO users VALUES ('one');");
  const rewards = createGamificationStore(db);
  const base = Date.UTC(2026, 9, 20, 17); // Oct 21 in Singapore.
  let data = library();
  const finish = (now, mode = 'short') => {
    const previous = structuredClone(data);
    data = start(data, mode);
    rewards.advance('one', previous, data, now);
    for (let i = 0; i < data.study.session.cardIds.length; i++) {
      data.study.session = revealAnswer(data.study.session);
      const before = structuredClone(data);
      data.study.session = rateCard(data.study.session, 'again');
      rewards.advance('one', before, data, now);
      rewards.advance('one', before, data, now); // Same rating cannot count twice.
    }
  };
  try {
    finish(base);
    let summary = rewards.load('one', data, base);
    assert.equal(summary.today, '2026-10-21');
    assert.equal(summary.todayShortSessions, 1);
    assert.equal(summary.points, 10);
    finish(base + 86400_000, 'cram');
    summary = rewards.load('one', data, base + 86400_000);
    assert.equal(summary.points, 20);
    assert.equal(summary.todayShortSessions, 0, 'Other modes earn points but not the short-session goal.');
    finish(base + 3 * 86400_000);
    finish(base + 3 * 86400_000);
    finish(base + 3 * 86400_000);
    summary = rewards.load('one', data, base + 3 * 86400_000);
    assert.equal(summary.points, 50);
    assert.equal(summary.badges.every(badge => badge.earned), true);
    assert.equal(summary.week.filter(day => day.sessions).length, 3);
    assert.equal(rewards.load('one', data, base + 20 * 86400_000).points, 50, 'Rest days never remove rewards.');
    assert.equal(rewards.load('one', data, base + 20 * 86400_000).week.filter(day => day.sessions).length, 0);
    const finished = structuredClone(data);
    finished.study.session.choiceSeed = 'imported-finished-queue';
    rewards.advance('one', data, finished, base);
    assert.equal(rewards.load('one', finished, base).sessionReward, 0);
    const skipped = start(library());
    rewards.advance('one', data, skipped, base);
    const old = structuredClone(skipped);
    for (let i = 0; i < 3; i++) skipped.study.session = rateCard(revealAnswer(skipped.study.session), 'good');
    rewards.advance('one', old, skipped, base);
    assert.equal(rewards.load('one', skipped, base).points, 50);
  } finally { db.close(); }
});

test('legacy goals default to one and invalid goal/timezone values are rejected', () => {
  const preferences = structuredClone(DEFAULT_PREFERENCES);
  delete preferences.dailySessionGoal;
  assert.equal(validatePreferences(preferences).dailySessionGoal, 1);
  for (const dailySessionGoal of [0, 6, 1.5, '3', null]) assert.throws(() => validatePreferences({ ...preferences, dailySessionGoal }));
  const data = start(library());
  for (const timezoneOffset of [841, -841, NaN, '480']) {
    data.study.timezoneOffset = timezoneOffset;
    assert.throws(() => validateAccountData(data), /timezone/);
  }
});

test('scheduled rewards and review history commit together, including a daily-limit finish', async () => {
  const store = createAccountStore();
  try {
    const userId = store.session(await store.register('scheduled', 'a sufficiently long password')).user.id;
    const data = start(library(), 'due');
    let result = store.save(userId, data, 0);
    let next = structuredClone(result.data);
    next.study.session = revealAnswer(next.study.session);
    result = store.save(userId, next, result.revision);
    next = structuredClone(result.data);
    next.preferences.dailyLimit = 1;
    const now = Date.now();
    const card = next.decks[0].cards[0];
    next.decks[0].cards[0] = scheduleReview(card, 'again', now, next.preferences.review);
    next.study.session = rateCard(next.study.session, 'again');
    next.study.session.cardIds = next.study.session.cardIds.slice(0, 1);
    const event = { deckId: data.decks[0].id, cardId: card.id, rating: 'again', reviewedAt: now, timezoneOffset: -480 };
    assert.throws(() => store.save(userId, structuredClone(next), result.revision, { ...event, cardId: 'wrong-card' }), /could not be recorded/);
    assert.equal(store.load(userId).data.gamification.points, 0);
    assert.equal(store.statistics(userId).history.length, 0);
    result = store.save(userId, next, result.revision, event);
    assert.equal(result.data.gamification.points, 10);
    assert.equal(result.data.gamification.todayShortSessions, 0);
    assert.equal(store.statistics(userId).history.length, 1);
  } finally { store.close(); }
});

test('empty or abandoned sessions receive no rewards', () => {
  const db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE users(id TEXT PRIMARY KEY); INSERT INTO users VALUES ('one');");
  const rewards = createGamificationStore(db);
  try {
    const empty = start(newAccountData());
    rewards.advance('one', {}, empty);
    assert.equal(rewards.load('one', empty).points, 0);
    const data = start(library());
    rewards.advance('one', empty, data);
    data.study.session = revealAnswer(data.study.session);
    const before = structuredClone(data);
    data.study.session = rateCard(data.study.session, 'good');
    rewards.advance('one', before, data);
    assert.equal(rewards.load('one', data).points, 0);
    start(data);
    rewards.advance('one', before, data);
    assert.equal(rewards.load('one', data).sessions, 0);
  } finally { db.close(); }
});

test('reward UI uses adult points or kids stars, accessible progress and completion-only rewards', () => {
  const previous = globalThis.document;
  const elements = new Map();
  globalThis.document = { getElementById: id => {
    if (!elements.has(id)) elements.set(id, {});
    return elements.get(id);
  } };
  try {
    const data = start(library());
    const state = { ...data, activeDeckId: data.decks[0].id, session: data.study.session,
      gamification: { points: 10, todayShortSessions: 1, week: [{ day: '2026-10-21', sessions: 1 }], badges: [], sessionReward: 10, rewardSeed: data.study.session.choiceSeed } };
    renderGamification(state, String);
    assert.match(elements.get('learning-progress').innerHTML, /10 points/);
    assert.match(elements.get('learning-progress').innerHTML, /Goal complete/);
    assert.equal(elements.get('session-reward').hidden, true);
    state.session.index = 3; state.preferences.kidsMode = true;
    renderGamification(state, String);
    assert.match(elements.get('session-reward').textContent, /\+10 stars/);
    assert.equal(elements.get('session-reward').hidden, false);
    state.session = { ...state.session, choiceSeed: 'different-session' };
    renderGamification(state, String);
    assert.equal(elements.get('session-reward').hidden, true, 'A restored queue must not display a different session’s reward.');
  } finally { globalThis.document = previous; }
});
