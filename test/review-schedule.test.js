import test from 'node:test';
import assert from 'node:assert/strict';
import { scheduleReview, getDueCards, getNextReviewAt, MINUTE } from '../src/domain/review-schedule.js';
import { createCard, upsertCard } from '../src/domain/library.js';
import { createDeckRepository } from '../src/storage/deck-repository.js';
import { createSession, revealAnswer, rateCard, getSessionStats } from '../src/domain/study-session.js';

const now = Date.UTC(2026, 9, 16, 8);
const card = { id: 'a', question: 'Question?', answer: 'Answer.' };
const deck = { id: 'deck', name: 'Test', description: '', cards: [card] };

test('three ratings give distinct initial intervals and never mutate the card', () => {
  for (const [rating, minutes] of [['again', 10], ['okay', 1440], ['good', 4320]]) {
    const updated = scheduleReview(card, rating, now);
    assert.equal(updated.review.dueAt, now + minutes * MINUTE);
    assert.equal(updated.review.lastRating, rating);
    assert.equal(updated.review.reviews, 1);
    assert.equal(updated.review.lastReviewedAt, now);
  }
  assert.equal(card.review, undefined);
  assert.throws(() => scheduleReview(card, 'invalid', now));
});

test('recall grows intervals, partial recall grows more slowly, and failure resets them', () => {
  const learned = scheduleReview(card, 'good', now);
  const good = scheduleReview(learned, 'good', learned.review.dueAt);
  const okay = scheduleReview(learned, 'okay', learned.review.dueAt);
  const again = scheduleReview(good, 'again', good.review.dueAt);
  assert.equal(good.review.intervalMinutes, 10800);
  assert.equal(okay.review.intervalMinutes, 5184);
  assert.equal(again.review.intervalMinutes, 10);
  assert.equal(again.review.reviews, 3);
  const huge = { ...learned, review: { ...learned.review, intervalMinutes: 365 * 1440 } };
  assert.equal(scheduleReview(huge, 'good', now).review.intervalMinutes, 365 * 1440);
});

test('due queues include new cards and exact due boundaries, preserving source order', () => {
  const scheduled = scheduleReview(card, 'again', now);
  const fresh = { ...card, id: 'new' };
  assert.deepEqual(getDueCards([scheduled, fresh], now), [fresh]);
  assert.deepEqual(getDueCards([scheduled, fresh], scheduled.review.dueAt), [scheduled, fresh]);
  assert.equal(getNextReviewAt([scheduled, fresh], now), scheduled.review.dueAt);
  assert.equal(getNextReviewAt([scheduled], scheduled.review.dueAt), null);
  assert.equal(getNextReviewAt([], now), null);
});

test('v1 cards remain due; v2 schedules survive saving, reloading, and content edits', () => {
  let saved = JSON.stringify({ version: 1, decks: [deck] });
  const storage = { getItem: () => saved, setItem: (key, value) => { saved = value; } };
  const repo = createDeckRepository(storage, []);
  assert.equal(getDueCards(repo.load()[0].cards, now).length, 1);
  const reviewed = upsertCard(repo.load()[0], scheduleReview(card, 'good', now));
  repo.save([reviewed]);
  assert.equal(JSON.parse(saved).version, 2);
  assert.equal(getDueCards(repo.load()[0].cards, now).length, 0);
  const edited = upsertCard(repo.load()[0], createCard('Edited?', 'Edited.', card.id));
  assert.deepEqual(edited.cards[0].review, reviewed.cards[0].review);
  saved = JSON.stringify({ version: 2, decks: [{ ...deck, cards: [{ ...card, review: { dueAt: 'bad' } }] }] });
  assert.throws(() => repo.load());
});

test('partial recall is counted independently and shuffled due queues exclude future cards', () => {
  const scheduled = scheduleReview(card, 'good', now);
  const due = [{ ...card, id: 'b' }, { ...card, id: 'c' }];
  let session = createSession(getDueCards([scheduled, ...due], now), true, () => 0);
  assert.deepEqual(session.cardIds, ['c', 'b']);
  session = rateCard(revealAnswer(session), 'okay');
  assert.equal(getSessionStats(session).okay, 1);
  assert.equal(getSessionStats(session).good, 0);
  assert.equal(session.revealed, false);
});
