import test from 'node:test';
import assert from 'node:assert/strict';
import { createCard, createDeck, updateDeck, removeDeck, upsertCard, removeCard } from '../src/domain/library.js';
import { createSession, revealAnswer, rateCard, getSessionStats } from '../src/domain/study-session.js';
import { createDeckRepository } from '../src/storage/deck-repository.js';
import { escapeHtml } from '../src/ui/render.js';

const cards = [{ id: 'a', question: 'A?', answer: 'A.' }, { id: 'b', question: 'B?', answer: 'B.' }];
test('ratings require a revealed card and completion cannot be rated twice', () => {
  let session = createSession(cards);
  assert.equal(rateCard(session, 'good'), session);
  session = rateCard(revealAnswer(session), 'good');
  session = rateCard(revealAnswer(session), 'again');
  assert.deepEqual(getSessionStats(session), { total: 2, completed: 2, good: 1, okay: 0, again: 1, finished: true });
  assert.equal(rateCard(revealAnswer(session), 'good').ratings.length, 2);
  assert.equal(getSessionStats(createSession([])).finished, true);
});
test('shuffling retains every card and leaves source order unchanged', () => {
  const session = createSession(cards, true, () => 0);
  assert.deepEqual(session.cardIds, ['b', 'a']);
  assert.deepEqual(cards.map(card => card.id), ['a', 'b']);
});
test('deck edits are immutable and validate blank fields', () => {
  const deck = { ...createDeck(' Test '), cards };
  assert.equal(deck.name, 'Test');
  assert.throws(() => createCard(' ', 'answer'));
  assert.throws(() => createDeck(' '));
  const updated = upsertCard(deck, createCard(' Updated? ', ' Yes. ', 'a'));
  assert.equal(updated.cards.length, 2);
  assert.equal(updated.cards[0].question, 'Updated?');
  assert.equal(deck.cards[0].question, 'A?');
  assert.equal(removeCard(updated, 'a').cards.length, 1);
  assert.equal(upsertCard(deck, createCard('C?', 'C.', 'c')).cards.length, 3);
});
test('repository round trips, isolates seed data, and rejects corrupt storage', () => {
  let value = null;
  const storage = { getItem: () => value, setItem: (key, next) => { value = next; } };
  const seed = [{ id: 'deck', name: 'Test', description: '', cards }];
  const repo = createDeckRepository(storage, seed);
  const loaded = repo.load(); loaded[0].name = 'Changed';
  assert.equal(seed[0].name, 'Test');
  repo.save(loaded);
  assert.deepEqual(repo.load(), loaded);
  value = '{bad'; assert.throws(() => repo.load());
  value = '{"version":99,"decks":[]}'; assert.throws(() => repo.load());
  value = '{"version":1,"decks":[{}]}'; assert.throws(() => repo.load());
  assert.throws(() => createDeckRepository({ setItem() { throw new Error('full'); } }, seed).save(seed));
});

test('deck updates preserve cards and sample identity, while deletion retains a usable library', () => {
  const original = { ...createDeck('Original', 'Description'), cards, sampleDeckId: 'sample-cloze' };
  const updated = updateDeck(original, ' Renamed ', ' New description ');
  assert.equal(updated.id, original.id);
  assert.equal(updated.name, 'Renamed');
  assert.equal(updated.description, 'New description');
  assert.equal(updated.cards, cards);
  assert.equal(updated.sampleDeckId, original.sampleDeckId);
  assert.equal(original.name, 'Original');
  assert.throws(() => updateDeck(original, ' '));
  assert.throws(() => updateDeck(original, 'x'.repeat(81)));
  assert.throws(() => updateDeck(original, 'Name', 'x'.repeat(241)));
  const other = createDeck('Other');
  assert.deepEqual(removeDeck([original, other], original.id), [other]);
  const remaining = removeDeck([original], original.id);
  assert.equal(remaining.length, 1);
  assert.notEqual(remaining[0].id, original.id);
  assert.deepEqual(remaining[0].cards, []);
  assert.throws(() => removeDeck([original], 'missing'), /no longer exists/);
});
test('user content is escaped for safe rendering', () => {
  assert.equal(escapeHtml('<img src="x" onerror=\'bad()\'> &'), '&lt;img src=&quot;x&quot; onerror=&#39;bad()&#39;&gt; &amp;');
});
