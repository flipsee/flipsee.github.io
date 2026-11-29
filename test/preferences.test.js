import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PREFERENCES, DEFAULT_REVIEW, validatePreferences, validateReview, getDailyProgress } from '../src/domain/preferences.js';
import { createPreferencesRepository, PREFERENCES_KEY } from '../src/storage/preferences-repository.js';
import { scheduleReview, MINUTE } from '../src/domain/review-schedule.js';
import { createStudySession } from '../src/domain/study-session.js';

const defaults = () => structuredClone(DEFAULT_PREFERENCES);
const now = new Date(2026, 9, 19, 12).getTime();
const card = { id: 'a', question: 'Question?', answer: 'Answer.' };

test('preferences round trip independently of the library, and defaults are isolated', () => {
  const storage = new Map([['still.library.v1', 'existing library']]);
  const repo = createPreferencesRepository({ getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) });
  const prefs = repo.load();
  prefs.review.againMinutes = 20;
  assert.equal(repo.load().review.againMinutes, 10);
  prefs.voiceURI = 'voice';
  prefs.appearance = 'dark';
  prefs.autoRead = 'answers';
  prefs.dailyLimit = 20;
  prefs.randomizeOrder = true;
  repo.save(prefs);
  assert.deepEqual(repo.load(), prefs);
  assert.equal(storage.get('still.library.v1'), 'existing library');
  storage.set(PREFERENCES_KEY, '{invalid');
  assert.throws(() => repo.load());
  storage.set(PREFERENCES_KEY, JSON.stringify({ version: 2, preferences: prefs }));
  assert.throws(() => repo.load());
  storage.set(PREFERENCES_KEY, JSON.stringify({ version: 1, preferences: { ...prefs, dailyLimit: -1 } }));
  assert.throws(() => repo.load());
});

test('invalid settings and inconsistent intervals cannot be saved', () => {
  for (const changes of [{ readingSpeed: 10 }, { autoRead: 'invalid' }, { dailyLimit: 1.5 }, { dailyLimit: -1 }, { appearance: 'blue' }, { keyboardHints: 'false' }]) {
    assert.throws(() => validatePreferences({ ...defaults(), ...changes }));
  }
  for (const changes of [
    { againMinutes: 0 }, { againMinutes: Infinity }, { okayDays: NaN }, { okayDays: 4 },
    { againMinutes: 1440 }, { okayMultiplier: 1 }, { goodMultiplier: 1.1 }, { maxDays: 2 }, { maxDays: 36501 }
  ]) assert.throws(() => validateReview({ ...DEFAULT_REVIEW, ...changes }));
  const repo = createPreferencesRepository({ setItem() { throw new Error('Storage full'); } });
  assert.throws(() => repo.save(defaults()), /Storage full/);
});

test('kids mode is a boolean account preference and older preferences default to off', () => {
  const legacy = defaults(); delete legacy.kidsMode;
  assert.equal(validatePreferences(legacy).kidsMode, false);
  assert.equal(validatePreferences({ ...defaults(), kidsMode: true }).kidsMode, true);
  for (const kidsMode of ['true', 'false', 1, null]) assert.throws(() => validatePreferences({ ...defaults(), kidsMode }));
});

test('custom schedules govern future ratings, minimums, resets and caps without moving existing due dates', () => {
  const review = { againMinutes: 30, okayDays: 2, goodDays: 5, okayMultiplier: 1.5, goodMultiplier: 3, maxDays: 20 };
  const existing = scheduleReview(card, 'good', now);
  const snapshot = structuredClone(existing);
  assert.equal(scheduleReview(card, 'again', now, review).review.intervalMinutes, 30);
  assert.equal(scheduleReview(card, 'okay', now, review).review.intervalMinutes, 2880);
  const learned = scheduleReview(card, 'good', now, review);
  assert.equal(learned.review.dueAt, now + 5 * 1440 * MINUTE);
  assert.equal(scheduleReview(learned, 'good', now, review).review.intervalMinutes, 15 * 1440);
  assert.equal(scheduleReview(learned, 'okay', now, review).review.intervalMinutes, 7.5 * 1440);
  assert.equal(scheduleReview(learned, 'again', now, review).review.intervalMinutes, 30);
  const long = { ...learned, review: { ...learned.review, intervalMinutes: 19 * 1440 } };
  assert.equal(scheduleReview(long, 'good', now, review).review.intervalMinutes, 20 * 1440);
  scheduleReview(existing, 'okay', now, review);
  assert.deepEqual(existing, snapshot);
  assert.throws(() => scheduleReview(card, 'good', now, { ...review, maxDays: 1 }));
});

test('daily limits span decks, survive reloads, and reset on the next local day', () => {
  const reviewed = scheduleReview(card, 'good', now);
  const decks = [
    { id: 'one', cards: [reviewed, { ...card, id: 'b' }, { ...card, id: 'c' }, { ...card, id: 'd' }] },
    { id: 'two', cards: [scheduleReview({ ...card, id: 'e' }, 'good', now)] }
  ];
  const prefs = { ...defaults(), dailyLimit: 3 };
  assert.deepEqual(getDailyProgress(decks, 3, now), { completed: 2, remaining: 1, reached: false });
  assert.equal(createStudySession(decks, 'one', prefs, now).cardIds.length, 1);
  assert.equal(createStudySession(JSON.parse(JSON.stringify(decks)), 'one', prefs, now).cardIds.length, 1);
  assert.deepEqual(createStudySession(decks, 'one', { ...prefs, dailyLimit: 2 }, now).cardIds, []);
  assert.equal(getDailyProgress(decks, 0, now).remaining, Infinity);
  const tomorrow = new Date(2026, 9, 20, 0).getTime();
  assert.equal(getDailyProgress(decks, 3, tomorrow).completed, 0);
  assert.equal(createStudySession(decks, 'one', prefs, tomorrow).cardIds.length, 3);
  // Shuffle the whole due queue before limiting, so later cards can be selected.
  assert.deepEqual(createStudySession(decks, 'one', { ...prefs, randomizeOrder: true }, now, () => 0).cardIds, ['c']);
});
