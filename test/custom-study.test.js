import test from 'node:test';
import assert from 'node:assert/strict';
import { createCard, createDeck, isLibrary } from '../src/domain/library.js';
import { normalizeTags, parseTags, validTags, deckTags } from '../src/domain/tags.js';
import { createStudySession, eligibleStudyCards, revealAnswer, rateCard, studyOptions, validateStudyOptions } from '../src/domain/study-session.js';
import { newAccountData, restoreAccountStudy, validateAccountData } from '../src/domain/account-data.js';
import { DEFAULT_PREFERENCES, localDay } from '../src/domain/preferences.js';
import { scheduleReview } from '../src/domain/review-schedule.js';
import { readDeckFile, exportDeckFile } from '../src/storage/deck-transfer.js';
import { createAccountStore } from '../server/account-store.js';

const now = new Date(2026, 9, 20, 12).getTime();
function fixture() {
  return { ...createDeck('Practice'), cards: [
    createCard('New', 'A', 'new', { tags: ['Biology'] }),
    scheduleReview(createCard('Missed', 'B', 'missed', { tags: ['biology', 'exam 1'] }), 'again', now),
    scheduleReview(createCard('Known', 'C', 'known', { tags: ['physics'] }), 'good', now),
    scheduleReview(createCard('Partial', 'D', 'partial', { tags: ['exam 1'] }), 'okay', now)
  ] };
}

test('tags normalize, validate, stay compatible with old cards and reject malformed data', () => {
  assert.deepEqual(parseTags(' Biology, exam   1, BIOLOGY, , '), ['biology', 'exam 1']);
  assert.deepEqual(normalizeTags(['ＣＡＴ', 'cat']), ['cat']);
  for (const value of ['tag', [42], ['x'.repeat(41)], Array.from({ length: 11 }, (_, i) => String(i)), ['has,comma']]) assert.throws(() => normalizeTags(value));
  assert.equal(validTags(['BIOLOGY']), false);
  assert.equal(validTags(['biology', 'biology']), false);
  assert.ok(isLibrary([{ ...createDeck('Legacy'), cards: [{ id: 'a', question: 'Q', answer: 'A' }] }]));
  const deck = fixture();
  assert.deepEqual(deckTags(deck), ['biology', 'exam 1', 'physics']);
  deck.cards[0].tags = [42];
  assert.equal(isLibrary([deck]), false);
});

test('custom queues include future cards, ignore daily limits, and filter tags by any match', () => {
  const deck = fixture(); const before = structuredClone(deck);
  const preferences = { ...DEFAULT_PREFERENCES, dailyLimit: 1 };
  assert.deepEqual(createStudySession([deck], deck.id, preferences, now).cardIds, []);
  assert.deepEqual(createStudySession([deck], deck.id, preferences, now, Math.random, { mode: 'cram', tags: [] }).cardIds, ['new', 'missed', 'known', 'partial']);
  assert.deepEqual(eligibleStudyCards(deck.cards, { mode: 'missed', tags: [] }, now).map(card => card.id), ['missed']);
  assert.deepEqual(eligibleStudyCards(deck.cards, { mode: 'tags', tags: ['biology', 'exam 1'] }, now).map(card => card.id), ['new', 'missed', 'partial']);
  assert.deepEqual(eligibleStudyCards(deck.cards, { mode: 'tags', tags: ['unknown'] }, now), []);
  const shuffled = createStudySession([deck], deck.id, { ...preferences, randomizeOrder: true }, now, () => 0, { mode: 'cram', tags: [] });
  assert.equal(new Set(shuffled.cardIds).size, 4);
  assert.notDeepEqual(shuffled.cardIds, deck.cards.map(card => card.id));
  assert.deepEqual(deck, before);
});

test('practice progress resumes after midnight and completion is not automatically restarted', () => {
  const deck = fixture(); const data = newAccountData([deck], { ...DEFAULT_PREFERENCES, dailyLimit: 1 });
  const options = { mode: 'tags', tags: ['biology'] };
  let session = createStudySession(data.decks, deck.id, data.preferences, now, Math.random, options);
  session = rateCard(revealAnswer(session), 'good');
  data.study = { day: localDay(now), activeDeckId: deck.id, view: 'study', session };
  validateAccountData(data);
  const resumed = restoreAccountStudy(data, now + 86400000);
  assert.equal(resumed.session.index, 1);
  assert.deepEqual(studyOptions(resumed.session), options);
  assert.equal(resumed.session.choiceSeed, session.choiceSeed);
  data.study.session = rateCard(revealAnswer(session), 'good');
  assert.equal(restoreAccountStudy(data, now + 86400000).session.index, 2);
  for (const selected of [{ mode: 'invalid', tags: [] }, { mode: 'tags', tags: [] }, { mode: 'tags', tags: ['BIOLOGY'] }, { mode: 'cram', tags: ['biology'] }, { mode: null, tags: [] }]) {
    assert.throws(() => validateStudyOptions(selected));
    data.study.session = { ...session, ...selected };
    assert.throws(() => validateAccountData(data));
  }
});

test('tags round trip through CSV/JSON and normal CSV tag input is normalized', () => {
  const deck = fixture();
  for (const format of ['csv', 'json']) {
    const restored = readDeckFile(exportDeckFile([deck], format).text, format)[0];
    assert.deepEqual(restored.cards.map(card => card.tags), deck.cards.map(card => card.tags));
  }
  const imported = readDeckFile('question,answer,tags\nQ,A,"Biology, Exam  1"', 'csv');
  assert.deepEqual(imported[0].cards[0].tags, ['biology', 'exam 1']);
});

test('practice sessions persist without changing schedules or recording scheduled-review statistics', async () => {
  const store = createAccountStore();
  try {
    const userId = store.session(await store.register('practice', 'a sufficiently long password')).user.id;
    const record = store.load(userId); const deck = fixture(); const data = newAccountData([deck]);
    data.study = { day: localDay(now), activeDeckId: deck.id, view: 'study', session: revealAnswer(createStudySession([deck], deck.id, data.preferences, now, Math.random, { mode: 'cram', tags: [] })) };
    store.save(userId, data, record.revision);
    const next = structuredClone(data); next.study.session = rateCard(data.study.session, 'good');
    const event = { deckId: deck.id, cardId: 'new', rating: 'good', reviewedAt: now, timezoneOffset: 0 };
    // Practice cannot be reported as a scheduled review, even with a matching schedule update.
    const invalid = structuredClone(next); invalid.decks[0].cards[0] = scheduleReview(deck.cards[0], 'good', now);
    assert.throws(() => store.save(userId, invalid, 1, event), /could not be recorded/);
    store.save(userId, next, 1);
    assert.deepEqual(store.load(userId).data.decks, data.decks);
    assert.equal(store.load(userId).data.study.session.index, 1);
    assert.deepEqual(store.statistics(userId).history, []);
  } finally { store.close(); }
});
