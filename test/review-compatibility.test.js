import test from 'node:test';
import assert from 'node:assert/strict';
import { createAccountStore } from '../server/account-store.js';
import { createCard } from '../src/domain/library.js';
import { scheduleReview } from '../src/domain/review-schedule.js';
import { createSession, revealAnswer, rateCard } from '../src/domain/study-session.js';
import { localDay } from '../src/domain/preferences.js';
import { resetDifficulty } from '../src/domain/difficult-cards.js';

function prepare(store, userId, rating) {
  const record = store.load(userId); const data = record.data; const deck = data.decks[0];
  if (!deck.cards.length) deck.cards.push(createCard('Question?', 'Answer'));
  const previous = deck.cards[0]; const now = Date.now();
  data.study = { activeDeckId: deck.id, day: localDay(now), view: 'study', session: revealAnswer(createSession([previous])) };
  store.save(userId, data, record.revision);
  const next = structuredClone(data);
  next.decks[0].cards[0] = scheduleReview(previous, rating, now, data.preferences.review);
  next.study.session = rateCard(data.study.session, rating);
  return { data: next, revision: record.revision + 1, event: { deckId: deck.id, cardId: previous.id, rating, reviewedAt: now, timezoneOffset: 0 } };
}

test('legacy review payloads are accepted and receive canonical server-side difficulty history', async () => {
  const store = createAccountStore();
  try {
    const userId = store.session(await store.register('compatibility', 'a sufficiently long password')).user.id;
    for (const rating of ['again', 'again', 'again', 'good']) {
      const pending = prepare(store, userId, rating);
      // Earlier browser versions submit only the original five scheduling fields.
      const review = pending.data.decks[0].cards[0].review;
      delete review.recentRatings; delete review.difficultyResetAtReview;
      const result = store.save(userId, pending.data, pending.revision, pending.event);
      const saved = store.load(userId).data.decks[0].cards[0].review;
      assert.equal(saved.lastRating, rating);
      assert.equal(saved.recentRatings.at(-1), rating);
      assert.deepEqual(result.data.decks[0].cards[0].review, saved);
    }
    assert.deepEqual(store.load(userId).data.decks[0].cards[0].review.recentRatings, ['again', 'again', 'again', 'good']);
    assert.equal(store.statistics(userId).history.length, 4);
  } finally { store.close(); }
});

test('review compatibility cannot change the scheduled interval or duplicate a recorded rating', async () => {
  const store = createAccountStore();
  try {
    const userId = store.session(await store.register('rejectinvalid', 'a sufficiently long password')).user.id;
    const pending = prepare(store, userId, 'good');
    delete pending.data.decks[0].cards[0].review.recentRatings;
    const invalid = structuredClone(pending.data); invalid.decks[0].cards[0].review.dueAt++;
    assert.throws(() => store.save(userId, invalid, pending.revision, pending.event), /could not be recorded/);
    assert.equal(store.statistics(userId).history.length, 0);
    store.save(userId, pending.data, pending.revision, pending.event);
    assert.throws(() => store.save(userId, pending.data, pending.revision, pending.event), /another device/);
    assert.equal(store.statistics(userId).history.length, 1);
  } finally { store.close(); }
});

test('legacy rating updates preserve rewrite resets and cannot replace server-side difficulty evidence', async () => {
  const store = createAccountStore();
  try {
    const userId = store.session(await store.register('preservehistory', 'a sufficiently long password')).user.id;
    for (let index = 0; index < 3; index++) {
      const pending = prepare(store, userId, 'again');
      store.save(userId, pending.data, pending.revision, pending.event);
    }
    const reset = store.load(userId);
    reset.data.decks[0].cards[0] = resetDifficulty(reset.data.decks[0].cards[0]);
    store.save(userId, reset.data, reset.revision);
    const pending = prepare(store, userId, 'again');
    // Valid but incomplete browser evidence must not erase the three recorded misses or reset marker.
    pending.data.decks[0].cards[0].review.recentRatings = ['again'];
    delete pending.data.decks[0].cards[0].review.difficultyResetAtReview;
    const result = store.save(userId, pending.data, pending.revision, pending.event);
    assert.deepEqual(result.data.decks[0].cards[0].review.recentRatings, ['again', 'again', 'again', 'again']);
    assert.equal(result.data.decks[0].cards[0].review.difficultyResetAtReview, 3);
    assert.equal(store.statistics(userId).history.length, 4);
  } finally { store.close(); }
});
