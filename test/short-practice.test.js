import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCard, createDeck } from '../src/domain/library.js';
import { scheduleReview } from '../src/domain/review-schedule.js';
import { createStudySession, revealAnswer, rateCard, studyOptions, validateStudyOptions } from '../src/domain/study-session.js';
import { newAccountData, validateAccountData, restoreAccountStudy } from '../src/domain/account-data.js';
import { DEFAULT_PREFERENCES, localDay } from '../src/domain/preferences.js';
import { renderApp } from '../src/ui/render.js';
import { connectCustomStudy } from '../src/ui/custom-study.js';

const now = Date.now();
const deck = { ...createDeck('Short practice'), cards: Array.from({ length: 7 }, (_, index) => scheduleReview(createCard(`Q${index}`, `A${index}`), 'good', now)) };

test('3–5 card sessions work with Kids mode on and off, ignore due dates and limits, and preserve cards', () => {
  const original = structuredClone(deck);
  for (const kidsMode of [false, true]) for (const cardLimit of [3, 4, 5]) {
    const preferences = { ...DEFAULT_PREFERENCES, kidsMode, dailyLimit: 1 };
    const session = createStudySession([deck], deck.id, preferences, now, Math.random, { mode: 'short', tags: [], cardLimit });
    assert.equal(session.cardIds.length, cardLimit);
    assert.equal(session.cardLimit, cardLimit);
    assert.equal(new Set(session.cardIds).size, cardLimit);
    assert.deepEqual(session.cardIds, deck.cards.slice(0, cardLimit).map(card => card.id));
  }
  assert.deepEqual(deck, original);
  assert.equal(createStudySession([deck], deck.id, DEFAULT_PREFERENCES, now, Math.random, { mode: 'short', tags: [] }).cardIds.length, 3);
  const small = { ...deck, cards: deck.cards.slice(0, 2) };
  assert.equal(createStudySession([small], small.id, DEFAULT_PREFERENCES, now, Math.random, { mode: 'short', tags: [], cardLimit: 5 }).cardIds.length, 2);
  const shuffled = createStudySession([deck], deck.id, { ...DEFAULT_PREFERENCES, randomizeOrder: true }, now, () => 0, { mode: 'short', tags: [], cardLimit: 3 });
  assert.notDeepEqual(shuffled.cardIds, deck.cards.slice(0, 3).map(card => card.id));
});

test('short size validation rejects invalid or oversized sessions and resume preserves the chosen size', () => {
  for (const cardLimit of [0, 2, 6, 3.5, '3', null]) assert.throws(() => validateStudyOptions({ mode: 'short', tags: [], cardLimit }));
  assert.throws(() => validateStudyOptions({ mode: 'cram', tags: [], cardLimit: 3 }));
  const data = newAccountData([deck]);
  let session = createStudySession(data.decks, deck.id, data.preferences, now, Math.random, { mode: 'short', tags: [], cardLimit: 4 });
  session = rateCard(revealAnswer(session), 'good');
  data.study = { day: localDay(now), activeDeckId: deck.id, view: 'study', session };
  validateAccountData(data);
  const resumed = restoreAccountStudy(data, now + 86400000).session;
  assert.equal(resumed.index, 1);
  assert.deepEqual(studyOptions(resumed), { mode: 'short', tags: [], cardLimit: 4 });
  while (session.index < session.cardIds.length) session = rateCard(revealAnswer(session), 'good');
  data.study.session = session;
  assert.equal(restoreAccountStudy(data, now + 86400000).session.index, 4);
  data.study.session.cardLimit = 3;
  assert.throws(() => validateAccountData(data), /invalid study/);
});

function elements() {
  return new Map([...readFileSync(new URL('../index.html', import.meta.url), 'utf8').matchAll(/id="([^"]+)"/g)].map(([, id]) => [id, {
    listeners: {}, classList: { toggle() {} }, setAttribute() {}, removeAttribute() {},
    addEventListener(type, fn) { this.listeners[type] = fn; }, showModal() { this.open = true; }, close() { this.open = false; this.listeners.close?.(); }
  }]));
}

test('short practice ends with You’re done for both profile modes, even with fewer available cards', () => {
  const previous = globalThis.document; const nodes = elements();
  globalThis.document = { getElementById: id => nodes.get(id) };
  try {
    for (const kidsMode of [false, true]) {
      const small = { ...deck, cards: deck.cards.slice(0, 2) };
      const state = { ...newAccountData([small], { ...DEFAULT_PREFERENCES, kidsMode, dailyLimit: 1 }), activeDeckId: small.id, view: 'study' };
      state.session = createStudySession([small], small.id, state.preferences, now, Math.random, { mode: 'short', tags: [], cardLimit: 5 });
      while (state.session.index < state.session.cardIds.length) state.session = rateCard(revealAnswer(state.session), 'good');
      renderApp(state, now);
      assert.equal(nodes.get('card-text').textContent, 'You’re done!');
      assert.match(nodes.get('card-hint').textContent, /2 cards/);
      assert.match(nodes.get('study-actions').innerHTML, /Start another short session/);
      assert.equal(nodes.get('flip-hint').hidden, true);
    }
  } finally { globalThis.document = previous; }
});

test('short-session controls preview size, retain failed-start drafts and disable empty decks', async () => {
  const previous = globalThis.document; const nodes = elements();
  globalThis.document = { getElementById: id => nodes.get(id) };
  const state = { ...newAccountData([deck]), activeDeckId: deck.id, session: { mode: 'due', tags: [] } };
  let selected; let fail = true;
  try {
    connectCustomStudy({ getState: () => state, stopSpeech() {}, onStart: async options => { if (fail) throw new Error('Offline'); selected = options; } });
    nodes.get('open-custom-study').listeners.click();
    nodes.get('custom-mode').value = 'short'; nodes.get('custom-mode').listeners.change();
    assert.equal(nodes.get('custom-short-field').hidden, false);
    assert.match(nodes.get('custom-preview').textContent, /3 matching cards/);
    nodes.get('custom-short-size').value = '5'; nodes.get('custom-short-size').listeners.change();
    assert.match(nodes.get('custom-preview').textContent, /5 matching cards/);
    await nodes.get('custom-study-form').listeners.submit({ preventDefault() {} });
    assert.equal(nodes.get('custom-study').open, true);
    assert.equal(nodes.get('custom-short-size').value, '5');
    fail = false; await nodes.get('custom-study-form').listeners.submit({ preventDefault() {} });
    assert.deepEqual(selected, { mode: 'short', tags: [], cardLimit: 5 });
    state.decks = [{ ...deck, cards: [] }];
    nodes.get('open-custom-study').listeners.click(); nodes.get('custom-mode').value = 'short'; nodes.get('custom-mode').listeners.change();
    assert.equal(nodes.get('custom-start').disabled, true);
  } finally { globalThis.document = previous; }
});
