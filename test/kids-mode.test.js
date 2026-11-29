import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCard, createDeck } from '../src/domain/library.js';
import { scheduleReview } from '../src/domain/review-schedule.js';
import { createStudySession } from '../src/domain/study-session.js';
import { newAccountData } from '../src/domain/account-data.js';
import { calendarDay } from '../src/domain/study-statistics.js';
import { renderApp, renderEditor } from '../src/ui/render.js';
import { renderStatistics } from '../src/ui/study-statistics.js';
import { connectCustomStudy } from '../src/ui/custom-study.js';
import { ratingOptions, encouragingRating } from '../src/ui/study-copy.js';

const now = Date.now();
function nodes() {
  return new Map([...readFileSync(new URL('../index.html', import.meta.url), 'utf8').matchAll(/id="([^"]+)"/g)].map(([, id]) => [id, {
    listeners: {}, classList: { toggle() {} }, setAttribute() {}, removeAttribute() {},
    addEventListener(type, fn) { this.listeners[type] = fn; }, showModal() { this.open = true; }, close() { this.open = false; this.listeners.close?.(); }
  }]));
}

test('child-friendly ratings preserve rating keys and keyboard shortcuts', () => {
  assert.deepEqual(ratingOptions(true).map(({ rating, key }) => [rating, key]), ratingOptions(false).map(({ rating, key }) => [rating, key]));
  assert.deepEqual(ratingOptions(true).map(option => option.label), ['Help me', 'Almost', 'Got it']);
  assert.ok(ratingOptions(true).every(option => option.icon !== '👎'));
  assert.match(encouragingRating('again'), /Let’s try again/);
  assert.match(encouragingRating('okay'), /You’re learning this/);
});

test('kids feedback is encouraging for incorrect, correct and skipped answers without altering comparisons', () => {
  const previous = globalThis.document; const elements = nodes();
  globalThis.document = { getElementById: id => elements.get(id) };
  const typed = createCard('Capital of France?', 'Paris', 'typed', { type: 'typed' });
  const choice = createCard('Select letters', '', 'choice', { type: 'choice', choices: ['A', 'B', 'C'], correctChoices: [0, 2] });
  const deck = { ...createDeck('Learning'), cards: [typed, choice] };
  const state = { ...newAccountData([deck]), activeDeckId: deck.id, view: 'study' };
  state.preferences.kidsMode = true;
  state.session = createStudySession([deck], deck.id, state.preferences, now);
  state.session.revealed = true;
  try {
    state.typedAttempt = { cardId: typed.id, value: '<b>London</b>' }; renderApp(state, now);
    assert.match(elements.get('typed-feedback').textContent, /Let’s try again.*You’re learning this/);
    assert.equal(elements.get('card-text').textContent, 'Paris');
    assert.doesNotMatch(elements.get('typed-feedback').textContent, /Wrong|Not a match|Not quite/);
    assert.match(elements.get('study-actions').innerHTML, /data-rating="again"/);
    assert.match(elements.get('study-actions').innerHTML, /Help me/);
    assert.match(elements.get('review-label').textContent, /Help me/);
    state.typedAttempt.value = 'PARIS'; renderApp(state, now);
    assert.match(elements.get('typed-feedback').textContent, /You got it/);
    state.typedAttempt.value = ''; renderApp(state, now);
    assert.match(elements.get('typed-feedback').textContent, /You’re learning this/);
    state.session.cardIds = [choice.id]; state.session.index = 0;
    state.choiceAttempt = { cardId: choice.id, indices: [0] }; renderApp(state, now);
    assert.match(elements.get('choice-feedback').textContent, /Let’s try again/);
    assert.match(elements.get('choice-feedback').textContent, /Here’s the answer: A, C/);
    state.choiceAttempt.indices = [0, 2]; renderApp(state, now);
    assert.match(elements.get('choice-feedback').textContent, /You got it/);
    state.choiceAttempt.indices = []; renderApp(state, now);
    assert.match(elements.get('choice-feedback').textContent, /You’re learning this/);
    state.preferences.kidsMode = false; state.choiceAttempt.indices = [1]; renderApp(state, now);
    assert.match(elements.get('choice-feedback').textContent, /Not quite/);
    assert.match(elements.get('study-actions').innerHTML, /Couldn’t recall/);
    assert.equal(elements.get('study-encouragement').hidden, true);
  } finally { globalThis.document = previous; }
});

test('extra-practice flags, editing guidance and study mode names avoid difficult labels in Kids mode', () => {
  const previous = globalThis.document; const elements = nodes();
  globalThis.document = { getElementById: id => elements.get(id) };
  let hard = createCard('A question', 'An answer', 'hard');
  for (let index = 0; index < 3; index++) hard = scheduleReview(hard, 'again', now);
  const deck = { ...createDeck('Learning'), cards: [hard] };
  const state = { ...newAccountData([deck]), activeDeckId: deck.id, view: 'study' };
  state.preferences.kidsMode = true;
  state.session = createStudySession([deck], deck.id, state.preferences, now, Math.random, { mode: 'difficult', tags: [] });
  try {
    renderApp(state, now);
    assert.match(elements.get('card-difficulty').textContent, /You’re learning this/);
    assert.doesNotMatch(elements.get('card-difficulty').textContent, /Difficult|Missed/);
    assert.match(elements.get('cards-list').innerHTML, />You’re learning this<\/p>/);
    assert.doesNotMatch(elements.get('cards-list').innerHTML, /Difficult ·/);
    assert.match(elements.get('schedule-info').textContent, /A little more practice/);
    state.encouragement = encouragingRating('again'); renderApp(state, now);
    assert.equal(elements.get('study-encouragement').hidden, false);
    assert.match(elements.get('study-encouragement').textContent, /Let’s try again/);
    const answerLabel = {};
    elements.get('editor-form').elements = { type: { value: 'basic' }, answer: { closest: () => answerLabel }, choices: {}, imageAlt: {} };
    for (const id of ['choice-fields', 'cloze-help', 'typed-help', 'image-fields']) elements.set(id, {});
    renderEditor('card', hard, state.preferences);
    assert.match(elements.get('editor-fields').innerHTML, /Start fresh after making this card clearer/);
    assert.doesNotMatch(elements.get('editor-fields').innerHTML, /Reset difficult-card detection/);
    connectCustomStudy({ getState: () => state, stopSpeech() {}, onStart() {} });
    elements.get('open-custom-study').listeners.click();
    assert.match(elements.get('custom-mode').innerHTML, /A little more practice/);
    assert.doesNotMatch(elements.get('custom-mode').innerHTML, /Practice difficult cards/);
    assert.doesNotMatch(elements.get('custom-difficulty-help').textContent, /Difficult|Couldn’t recall/);
    state.preferences.kidsMode = false; renderApp(state, now);
    assert.match(elements.get('card-difficulty').textContent, /Difficult card/);
    assert.equal(elements.get('study-encouragement').textContent, '');
    elements.get('open-custom-study').listeners.click();
    assert.match(elements.get('custom-mode').innerHTML, /Practice difficult cards/);
  } finally { globalThis.document = previous; }
});

test('statistics use child-friendly labels while retention and counts remain identical', () => {
  const previous = globalThis.document; const elements = nodes();
  globalThis.document = { getElementById: id => elements.get(id) };
  const result = { startedAt: now, workload: [], daily: [{ day: calendarDay(now), total: 3, good: 1, okay: 1, again: 1, repeatTotal: 2, repeatGood: 1 }],
    history: [{ reviewedAt: now, deckName: 'Deck', question: 'Question', rating: 'again', isNew: 0 }] };
  try {
    renderStatistics(result, 30, now, true);
    assert.equal(elements.get('stats-retention').textContent, '50%');
    assert.match(elements.get('stats-history').innerHTML, /Help me/);
    assert.equal(elements.get('stats-again-heading').textContent, 'Help me');
    assert.doesNotMatch(elements.get('stats-breakdown').textContent, /Couldn’t recall|Partly recalled/);
    renderStatistics(result, 30, now, false);
    assert.equal(elements.get('stats-retention').textContent, '50%');
    assert.match(elements.get('stats-history').innerHTML, /Couldn’t recall/);
    assert.equal(elements.get('stats-again-heading').textContent, 'Missed');
  } finally { globalThis.document = previous; }
});
