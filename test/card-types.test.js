import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCard, createDeck, upsertCard, isLibrary } from '../src/domain/library.js';
import { cardText, matchesAnswer, validImage, MAX_IMAGE_BYTES, choiceOrder, correctChoices, isCorrectSelection } from '../src/domain/card-types.js';
import { scheduleReview } from '../src/domain/review-schedule.js';
import { createStudySession } from '../src/domain/study-session.js';
import { newAccountData } from '../src/domain/account-data.js';
import { createAccountStore } from '../server/account-store.js';
import { renderApp, renderEditor } from '../src/ui/render.js';
import { validateAccountData, restoreAccountStudy } from '../src/domain/account-data.js';
import { localDay } from '../src/domain/preferences.js';

const imageData = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9WQAAAAASUVORK5CYII=';
const image = (side = 'question') => createCard('Identify this shape', 'Circle', 'image', { type: 'image', imageData, imageAlt: 'A geometric shape', imageSide: side });

test('cloze blanks hide every answer, reveal together, and reject malformed markers', () => {
  const card = createCard('{{Paris}} is in {{France}}.', '', 'cloze', { type: 'cloze' });
  assert.equal(cardText(card), '[…] is in […].');
  assert.equal(cardText(card, true), 'Paris is in France.');
  for (const text of ['No blanks', '{{ }}', '{{Paris}', '{{{Paris}}}', '{{Paris}} {{}}']) {
    assert.throws(() => createCard(text, '', 'bad', { type: 'cloze' }), /double braces/);
  }
});

test('typed comparisons normalize case, Unicode and whitespace but retain meaningful differences', () => {
  assert.ok(matchesAnswer('  NEW\n York ', 'New York'));
  assert.ok(matchesAnswer('cafe\u0301', 'café'));
  assert.equal(matchesAnswer('Paris?', 'Paris'), false);
  assert.equal(matchesAnswer('', 'Paris'), false);
});

test('multiple choice validates options and derives its answer from the correct option', () => {
  const card = createCard('Capital?', 'ignored', 'choice', { type: 'choice', choices: [' Paris ', 'London'], correctChoice: 0 });
  assert.equal(card.answer, 'Paris');
  assert.deepEqual(card.choices, ['Paris', 'London']);
  for (const choices of [[], ['Paris'], ['Paris', ' PARIS '], ['Paris', ''], ['A', 42], ['A', 'x'.repeat(501)], ['1', '2', '3', '4', '5', '6', '7']]) {
    assert.throws(() => createCard('Q', '', 'choice', { type: 'choice', choices, correctChoice: 0 }), /distinct choices/);
  }
  for (const correctChoice of [-1, 2, 0.5, '0', undefined]) assert.throws(() => createCard('Q', '', 'choice', { type: 'choice', choices: ['A', 'B'], correctChoice }), /correct option/);
  const invalid = { ...card, answer: 'London' };
  assert.equal(isLibrary([{ ...createDeck('Test'), cards: [invalid] }]), false);
  const reviewed = scheduleReview(card, 'good');
  const changed = upsertCard({ ...createDeck('Test'), cards: [reviewed] }, createCard('New question', 'Answer', card.id));
  assert.deepEqual(changed.cards[0].choices, []);
  assert.equal(changed.cards[0].correctChoice, null);
  assert.deepEqual(changed.cards[0].review, reviewed.review);
});

test('image validation restricts format, size, description and side on both creation and library loads', () => {
  assert.ok(validImage(imageData));
  for (const data of ['https://example.com/a.png', 'data:image/svg+xml;base64,AAAA', 'data:image/png;base64,\" onerror=\"bad', 'data:image/png;base64,' + 'A'.repeat(MAX_IMAGE_BYTES * 2)]) assert.equal(validImage(data), false);
  for (const options of [{ imageData: 'bad' }, { imageAlt: '' }, { imageSide: 'both' }]) {
    const invalid = { ...image(), ...options };
    assert.equal(isLibrary([{ ...createDeck('Test'), cards: [invalid] }]), false);
  }
});

test('multiple-answer grading requires the exact set and accepts legacy single-answer cards', () => {
  const card = createCard('Mammals?', '', 'multi', { type: 'choice', choices: ['Bat', 'Shark', 'Dolphin'], correctChoices: [2, 0], explanation: ' They feed their young milk. ' });
  assert.equal(card.answer, 'Bat\nDolphin');
  assert.equal(card.explanation, 'They feed their young milk.');
  assert.ok(isCorrectSelection(card, [0, 2]));
  for (const selected of [[], [0], [2], [0, 1, 2], [0, 0], [0, 2, 2], ['0', '2']]) assert.equal(isCorrectSelection(card, selected), false);
  const legacy = { id: 'old', type: 'choice', question: 'Q', answer: 'B', choices: ['A', 'B'], correctChoice: 1 };
  assert.deepEqual(correctChoices(legacy), [1]);
  assert.ok(isCorrectSelection(legacy, [1]));
  assert.ok(isLibrary([{ ...createDeck('Legacy'), cards: [legacy] }]));
  for (const correct of [[], [0, 0], [-1], [3], [0, '2'], null, {}]) {
    assert.throws(() => createCard('Q', '', 'multi', { type: 'choice', choices: ['A', 'B', 'C'], correctChoices: correct }), /correct option/);
  }
  for (const options of [{ explanation: 'x'.repeat(5001) }, { explanation: 42 }, { shuffleChoices: 'yes' }]) {
    assert.throws(() => createCard('Q', '', 'bad', { type: 'choice', choices: ['A', 'B'], correctChoices: [0, 1], ...options }));
  }
});

test('option shuffling preserves original indices and is stable for saved sessions', () => {
  const card = createCard('Q', '', 'shuffle', { type: 'choice', choices: ['A', 'B', 'C', 'D', 'E', 'F'], correctChoices: [1, 4] });
  const before = structuredClone(card);
  const orders = Array.from({ length: 10 }, (_, i) => choiceOrder(card, String(i)));
  assert.ok(new Set(orders.map(order => order.join(','))).size > 1);
  for (const order of orders) {
    assert.deepEqual([...order].sort(), [0, 1, 2, 3, 4, 5]);
    assert.ok(isCorrectSelection(card, order.filter(index => correctChoices(card).includes(index))));
  }
  assert.deepEqual(card, before);
  assert.deepEqual(choiceOrder({ ...card, shuffleChoices: false }, 'seed'), [0, 1, 2, 3, 4, 5]);
  const data = newAccountData(); data.decks[0].cards = [card];
  const deck = data.decks[0];
  const session = createStudySession(data.decks, deck.id, data.preferences);
  data.study = { activeDeckId: deck.id, view: 'study', day: localDay(), session };
  validateAccountData(data);
  const order = choiceOrder(card, session.choiceSeed);
  const restored = restoreAccountStudy(JSON.parse(JSON.stringify(data)));
  assert.equal(restored.session.choiceSeed, session.choiceSeed);
  assert.deepEqual(choiceOrder(card, restored.session.choiceSeed), order);
  assert.notEqual(createStudySession(data.decks, deck.id, data.preferences).choiceSeed, session.choiceSeed);
  data.study.session.choiceSeed = 42;
  assert.throws(() => validateAccountData(data), /invalid study/);
});

test('changing types preserves schedules, clears old image fields, and accepts legacy basic cards', () => {
  const original = scheduleReview(image(), 'good');
  const deck = { ...createDeck('Test'), cards: [original] };
  const changed = upsertCard(deck, createCard('Type it', 'Circle', original.id, { type: 'typed' }));
  assert.deepEqual(changed.cards[0].review, original.review);
  assert.equal(changed.cards[0].imageData, '');
  assert.equal(original.type, 'image');
  assert.ok(isLibrary([{ ...deck, cards: [{ id: 'legacy', question: 'Old?', answer: 'Yes' }] }]));
});

test('all card types round trip through account storage and use the same due queue', async () => {
  const store = createAccountStore();
  try {
    const token = await store.register('cardtypes', 'a sufficiently long password');
    const { user } = store.session(token);
    const data = newAccountData();
    data.decks[0].cards = [createCard('Q', 'A'), createCard('{{Hidden}} text', '', 'cloze', { type: 'cloze' }), image(), createCard('Q', 'A', 'typed', { type: 'typed' })];
    data.decks[0].cards.push(createCard('Choose', '', 'choice', { type: 'choice', choices: ['A', 'B'], correctChoice: 1 }));
    data.decks[0].cards.push(createCard('Choose several', '', 'multi', { type: 'choice', choices: ['A', 'B', 'C'], correctChoices: [0, 2], explanation: 'A and C are correct.', shuffleChoices: false }));
    store.save(user.id, data, 0);
    const { gamification, ...loaded } = store.load(user.id).data;
    assert.deepEqual(loaded, data);
    assert.equal(gamification.points, 0);
    const session = createStudySession(data.decks, data.decks[0].id, data.preferences);
    assert.equal(session.cardIds.length, 6);
    const invalid = structuredClone(data); invalid.decks[0].cards[2].imageData = 'javascript:bad';
    assert.throws(() => store.save(user.id, invalid, 1), /invalid library/);
    const invalidChoice = structuredClone(data); invalidChoice.decks[0].cards[4].correctChoice = 10;
    assert.throws(() => store.save(user.id, invalidChoice, 1), /invalid library/);
    const invalidMulti = structuredClone(data); invalidMulti.decks[0].cards[5].correctChoices = [0, 8];
    assert.throws(() => store.save(user.id, invalidMulti, 1), /invalid library/);
  } finally { store.close(); }
});

test('study rendering hides cloze answers and answer-side images and gives typed feedback', () => {
  const previous = globalThis.document;
  const elements = new Map([...readFileSync(new URL('../index.html', import.meta.url), 'utf8').matchAll(/id="([^"]+)"/g)].map(([, id]) => [id, {
    classList: { toggle() {} }, setAttribute() {}, removeAttribute(name) { delete this[name]; }
  }]));
  globalThis.document = { getElementById: id => elements.get(id) };
  const data = newAccountData();
  const card = createCard('Capital: {{Paris}}', '', 'cloze', { type: 'cloze' });
  data.decks[0].cards = [card];
  const state = { ...data, activeDeckId: data.decks[0].id, view: 'study', session: createStudySession(data.decks, data.decks[0].id, data.preferences) };
  try {
    renderApp(state);
    assert.equal(elements.get('card-text').textContent, 'Capital: […]');
    state.session.revealed = true; renderApp(state);
    assert.equal(elements.get('card-text').textContent, 'Capital: Paris');
    state.decks[0].cards = [image('answer')]; state.session.cardIds = ['image']; state.session.revealed = false;
    renderApp(state); assert.equal(elements.get('card-image').hidden, true);
    state.session.revealed = true; renderApp(state);
    assert.equal(elements.get('card-image').src, imageData);
    state.decks[0].cards = [createCard('Capital?', 'Paris', 'typed', { type: 'typed' })]; state.session.cardIds = ['typed'];
    state.typedAttempt = { cardId: 'typed', value: ' paris ' }; renderApp(state);
    assert.match(elements.get('typed-feedback').textContent, /Correct!/);
    state.typedAttempt.value = 'London'; renderApp(state);
    assert.match(elements.get('typed-feedback').textContent, /Not a match/);
    assert.equal(elements.get('card-image').hidden, true);
    const choice = createCard('Pick all', '', 'choice', { type: 'choice', choices: ['<b>A</b>', 'B', 'C'], correctChoices: [1, 2], explanation: '<img src=x onerror=bad>' });
    state.decks[0].cards = [choice]; state.session.cardIds = ['choice']; state.session.revealed = false;
    renderApp(state);
    assert.equal(elements.get('choice-form').hidden, false);
    assert.match(elements.get('choice-options').innerHTML, /&lt;b&gt;A&lt;\/b&gt;/);
    assert.doesNotMatch(elements.get('choice-options').innerHTML, /correct answer/);
    assert.match(elements.get('choice-options').innerHTML, /type="checkbox"/);
    assert.equal(elements.get('choice-instructions').textContent, 'Select all correct answers');
    assert.equal(elements.get('choice-explanation').textContent, '');
    assert.equal(elements.get('choice-explanation').hidden, true);
    const displayOrder = () => [...elements.get('choice-options').innerHTML.matchAll(/name="choice" value="(\d+)"/g)].map(match => match[1]);
    const originalOrder = displayOrder();
    state.choiceAttempt = { cardId: choice.id, indices: [0] }; state.session.revealed = true; renderApp(state);
    assert.match(elements.get('choice-feedback').textContent, /Not quite/);
    assert.match(elements.get('choice-options').innerHTML, /disabled/);
    assert.deepEqual(displayOrder(), originalOrder);
    assert.equal(elements.get('choice-explanation').textContent, 'Explanation: <img src=x onerror=bad>');
    assert.equal(elements.get('choice-explanation').hidden, false);
    state.choiceAttempt.indices = [1]; renderApp(state);
    assert.match(elements.get('choice-feedback').textContent, /Not quite/);
    state.choiceAttempt.indices = [1, 2]; renderApp(state);
    assert.match(elements.get('choice-feedback').textContent, /Correct!/);
    state.choiceAttempt = null; renderApp(state);
    assert.match(elements.get('choice-feedback').textContent, /No option selected/);
    const answerLabel = {};
    elements.get('editor-form').elements = { type: { value: 'choice' }, answer: { closest: () => answerLabel }, choices: {}, imageAlt: {} };
    for (const id of ['choice-fields', 'cloze-help', 'typed-help', 'image-fields']) elements.set(id, {});
    renderEditor('card', choice);
    assert.equal(answerLabel.hidden, true);
    assert.equal(elements.get('editor-form').elements.choices.required, true);
    assert.match(elements.get('editor-fields').innerHTML, /&lt;b&gt;A&lt;\/b&gt;\nB/);
    assert.match(elements.get('editor-fields').innerHTML, /name="correctChoices" value="1" checked/);
    assert.match(elements.get('editor-fields').innerHTML, /name="correctChoices" value="2" checked/);
    assert.match(elements.get('editor-fields').innerHTML, /&lt;img src=x onerror=bad&gt;/);
    state.decks[0].cards = []; state.session.cardIds = []; state.session.index = 0;
    state.typedAttempt = null; state.choiceAttempt = null;
    assert.doesNotThrow(() => renderApp(state));
    assert.equal(elements.get('typed-form').hidden, true);
    assert.equal(elements.get('choice-form').hidden, true);
  } finally { globalThis.document = previous; }
});
