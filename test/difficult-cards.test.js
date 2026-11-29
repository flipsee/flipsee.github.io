import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCard, createDeck, upsertCard, isLibrary } from '../src/domain/library.js';
import { scheduleReview, isReview } from '../src/domain/review-schedule.js';
import { difficultyInfo, isDifficult, resetDifficulty, trackedRatings } from '../src/domain/difficult-cards.js';
import { createStudySession, createSession, revealAnswer, rateCard } from '../src/domain/study-session.js';
import { newAccountData, restoreAccountStudy } from '../src/domain/account-data.js';
import { DEFAULT_PREFERENCES, localDay } from '../src/domain/preferences.js';
import { readDeckFile, exportDeckFile } from '../src/storage/deck-transfer.js';
import { createAccountStore } from '../server/account-store.js';
import { renderApp, renderEditor } from '../src/ui/render.js';

const now = Date.now();
function reviewed(ratings, card = createCard('Hard question?', 'Answer', 'hard')) {
  return ratings.reduce((current, rating, index) => scheduleReview(current, rating, now + index), card);
}

test('difficulty requires repeated misses, uses bounded evidence and recovers after two recalled reviews', () => {
  assert.equal(isDifficult(createCard('New?', 'A')), false);
  assert.equal(isDifficult(reviewed(['again', 'again'])), false);
  const difficult = reviewed(['again', 'okay', 'again', 'good', 'again']);
  assert.deepEqual(difficultyInfo(difficult), { difficult: true, misses: 3, tracked: 5 });
  assert.equal(isDifficult(scheduleReview(difficult, 'good', now)), true);
  const recovered = scheduleReview(scheduleReview(difficult, 'good', now), 'good', now);
  assert.equal(isDifficult(recovered), false);
  const later = scheduleReview(recovered, 'okay', now);
  assert.equal(isDifficult(later), false); // Earlier misses do not immediately re-flag a recovered card.
  assert.equal(isDifficult(reviewed(['again', 'again'], later)), false);
  assert.equal(isDifficult(reviewed(['again', 'again', 'again'], later)), true);
  const oldPattern = reviewed(['again', 'again', 'again', ...Array(8).fill('okay')]);
  assert.equal(oldPattern.review.recentRatings.length, 8);
  assert.equal(isDifficult(oldPattern), false);
  assert.equal(isDifficult({ ...difficult, review: { ...difficult.review, recentRatings: undefined } }), false);
});

test('rewrite resets preserve schedules, lifetime reviews and source data but restart difficulty evidence', () => {
  const original = reviewed(['again', 'again', 'again']);
  const reset = resetDifficulty(original);
  assert.equal(isDifficult(original), true);
  assert.equal(isDifficult(reset), false);
  assert.equal(reset.review.dueAt, original.review.dueAt);
  assert.equal(reset.review.lastReviewedAt, original.review.lastReviewedAt);
  assert.equal(reset.review.reviews, original.review.reviews);
  assert.deepEqual(trackedRatings(reset.review), []);
  assert.equal(isDifficult(reviewed(['again', 'again'], reset)), false);
  assert.equal(isDifficult(reviewed(['again', 'again', 'again'], reset)), true);
  const deck = { ...createDeck('Test'), cards: [original] };
  const edited = upsertCard(deck, createCard('Clearer question?', 'Answer', original.id));
  assert.equal(isDifficult(edited.cards[0]), true); // Normal editing preserves evidence unless reset is selected.
});

test('difficulty evidence is validated, backward compatible and preserved only in scheduled backups', () => {
  const original = reviewed(['again', 'again', 'again']);
  assert.ok(isReview(original.review));
  for (const change of [{ recentRatings: [] }, { recentRatings: ['unknown'] }, { recentRatings: Array(9).fill('again') },
    { recentRatings: ['good'] }, { difficultyResetAtReview: 4 }, { difficultyResetAtReview: -1 }, { difficultyResetAtReview: '0' }]) {
    assert.equal(Boolean(isReview({ ...original.review, ...change })), false);
    assert.equal(isLibrary([{ ...createDeck('Invalid'), cards: [{ ...original, review: { ...original.review, ...change } }] }]), false);
  }
  const legacy = structuredClone(original); delete legacy.review.recentRatings;
  assert.ok(isReview(legacy.review));
  assert.equal(scheduleReview(legacy, 'again', now).review.recentRatings.length, 2);
  const deck = { ...createDeck('Back up'), cards: [original, resetDifficulty({ ...original, id: 'reset' })] };
  for (const format of ['csv', 'json']) {
    const restored = readDeckFile(exportDeckFile([deck], format).text, format)[0];
    assert.equal(isDifficult(restored.cards[0]), true);
    assert.equal(isDifficult(restored.cards[1]), false);
    const shared = readDeckFile(exportDeckFile([deck], format, false).text, format)[0];
    assert.ok(shared.cards.every(card => !isDifficult(card)));
  }
});

test('difficult practice includes future cards, bypasses review limits and resumes without changing flags', () => {
  const hard = reviewed(['again', 'again', 'again']);
  const deck = { ...createDeck('Practice'), cards: [hard, reviewed(['again'], createCard('Missed once?', 'A', 'once')), createCard('New?', 'A', 'new')] };
  const data = newAccountData([deck], { ...DEFAULT_PREFERENCES, dailyLimit: 1 });
  const session = createStudySession([deck], deck.id, data.preferences, now, Math.random, { mode: 'difficult', tags: [] });
  assert.deepEqual(session.cardIds, ['hard']);
  data.study = { day: localDay(now), activeDeckId: deck.id, view: 'study', session: rateCard(revealAnswer(session), 'good') };
  const resumed = restoreAccountStudy(data, now + 86400000);
  assert.equal(resumed.session.mode, 'difficult');
  assert.equal(resumed.session.index, 1);
  assert.equal(isDifficult(data.decks[0].cards[0]), true);
});

test('recorded pre-feature history hydrates difficulty without inventing reviews or leaking between accounts', async () => {
  const store = createAccountStore();
  try {
    const userId = store.session(await store.register('hardcards', 'a sufficiently long password')).user.id;
    const sam = store.session(await store.register('samcards', 'a sufficiently long password')).user.id;
    function record(rating, timestamp) {
      const previous = store.load(userId); const data = previous.data; const deck = data.decks[0];
      if (!deck.cards.length) deck.cards = [createCard('Hard?', 'Answer', 'hard')];
      const card = deck.cards[0];
      data.study = { day: localDay(timestamp), activeDeckId: deck.id, view: 'study', session: revealAnswer(createSession([card])) };
      store.save(userId, data, previous.revision);
      const next = structuredClone(data); next.decks[0].cards[0] = scheduleReview(card, rating, timestamp);
      next.study.session = rateCard(data.study.session, rating);
      store.save(userId, next, previous.revision + 1, { deckId: deck.id, cardId: card.id, rating, reviewedAt: timestamp, timezoneOffset: 0 });
    }
    for (let index = 0; index < 3; index++) record('again', now + index);
    const legacy = store.load(userId); delete legacy.data.decks[0].cards[0].review.recentRatings;
    store.save(userId, legacy.data, legacy.revision);
    const restored = store.load(userId);
    assert.deepEqual(restored.data.decks[0].cards[0].review.recentRatings, ['again', 'again', 'again']);
    assert.equal(restored.revision, legacy.revision + 1); // Hydration itself is read-only.
    assert.equal(isDifficult(restored.data.decks[0].cards[0]), true);
    const other = store.load(sam); other.data.decks = structuredClone(legacy.data.decks); other.data.study = null;
    store.save(sam, other.data, other.revision);
    assert.equal(store.load(sam).data.decks[0].cards[0].review.recentRatings, undefined);
    assert.equal(isDifficult(store.load(sam).data.decks[0].cards[0]), false);
    record('good', now + 3); record('good', now + 4);
    assert.equal(isDifficult(store.load(userId).data.decks[0].cards[0]), false);
    assert.equal(store.statistics(userId).history.length, 5);
  } finally { store.close(); }
});

test('difficult-card badges, filtering, study guidance and rewrite controls render safely', () => {
  const previous = globalThis.document;
  const elements = new Map([...readFileSync(new URL('../index.html', import.meta.url), 'utf8').matchAll(/id="([^"]+)"/g)].map(([, id]) => [id, {
    classList: { toggle() {} }, setAttribute() {}, removeAttribute() {}
  }]));
  globalThis.document = { getElementById: id => elements.get(id) };
  try {
    const hard = reviewed(['again', 'again', 'again'], createCard('<img onerror=bad>', 'A', 'hard'));
    const deck = { ...createDeck('Test'), cards: [hard, createCard('Easy question', 'A')] };
    const state = { ...newAccountData([deck]), activeDeckId: deck.id, view: 'cards', difficultOnly: true };
    state.session = createStudySession([deck], deck.id, state.preferences, now, Math.random, { mode: 'difficult', tags: [] });
    renderApp(state, now);
    assert.equal(elements.get('difficult-count').textContent, 1);
    assert.equal(elements.get('study-difficulty').hidden, false);
    assert.match(elements.get('cards-list').innerHTML, /Difficult · 3 misses/);
    assert.match(elements.get('cards-list').innerHTML, /&lt;img onerror=bad&gt;/);
    assert.doesNotMatch(elements.get('cards-list').innerHTML, /Easy question/);
    const answerLabel = {};
    elements.get('editor-form').elements = { type: { value: 'basic' }, answer: { closest: () => answerLabel }, choices: {}, imageAlt: {} };
    for (const id of ['choice-fields', 'cloze-help', 'typed-help', 'image-fields']) elements.set(id, {});
    renderEditor('card', hard);
    assert.match(elements.get('editor-fields').innerHTML, /name="resetDifficulty"/);
    assert.match(elements.get('editor-fields').innerHTML, /one fact/);
    state.decks[0].cards[0] = resetDifficulty(hard);
    renderApp(state, now);
    assert.equal(elements.get('difficult-panel').hidden, true);
    assert.match(elements.get('cards-list').innerHTML, /No difficult cards/);
  } finally { globalThis.document = previous; }
});
