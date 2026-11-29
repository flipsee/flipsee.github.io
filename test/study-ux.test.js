import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { connectMobileNavigation } from '../src/ui/mobile-navigation.js';
import { renderApp } from '../src/ui/render.js';
import { newAccountData, restoreAccountStudy, validateAccountData } from '../src/domain/account-data.js';
import { createStudySession, rateCard, revealAnswer } from '../src/domain/study-session.js';
import { localDay } from '../src/domain/preferences.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
function nodes() {
  return new Map([...html.matchAll(/id="([^"]+)"/g)].map(([, id]) => [id, {
    listeners: {}, attributes: {}, classList: { toggle() {} },
    setAttribute(key, value) { this.attributes[key] = value; }, removeAttribute() {},
    addEventListener(type, fn) { this.listeners[type] = fn; }, focus() { this.focused = true; }
  }]));
}
function account(now, mode = 'short') {
  const data = newAccountData();
  data.decks[0].cards = [{ id: 'one', question: 'Question?', answer: 'Answer' }];
  data.study = { activeDeckId: data.decks[0].id, view: 'study', day: localDay(now),
    session: createStudySession(data.decks, data.decks[0].id, data.preferences, now, Math.random, { mode, tags: [], ...(mode === 'short' ? { cardLimit: 3 } : {}) }) };
  return data;
}

test('mobile deck disclosure supports toggle, close, Escape, focus return, and busy state', () => {
  const previous = globalThis.document; const elements = nodes(); const listeners = {};
  globalThis.document = { getElementById: id => elements.get(id), addEventListener: (type, fn) => { listeners[type] = fn; } };
  let allowed = true; let stopped = 0;
  try {
    const close = connectMobileNavigation({ canInteract: () => allowed, stopSpeech: () => stopped++ });
    elements.get('toggle-decks').listeners.click();
    assert.equal(elements.get('toggle-decks').attributes['aria-expanded'], 'true');
    assert.equal(elements.get('app-shell').attributes['data-decks-open'], 'true');
    assert.equal(elements.get('close-decks').focused, true);
    assert.equal(stopped, 1);
    allowed = false; elements.get('close-decks').listeners.click();
    assert.equal(elements.get('toggle-decks').attributes['aria-expanded'], 'true');
    allowed = true; let prevented = false;
    listeners.keydown({ key: 'Escape', preventDefault() { prevented = true; } });
    assert.equal(prevented, true);
    assert.equal(elements.get('toggle-decks').attributes['aria-expanded'], 'false');
    assert.equal(elements.get('toggle-decks').focused, true);
    elements.get('toggle-decks').listeners.click(); close('study-tab');
    assert.equal(elements.get('study-tab').focused, true);
    assert.equal(elements.get('app-shell').attributes['data-decks-open'], 'false');
    allowed = false; elements.get('toggle-decks').listeners.click();
    assert.equal(elements.get('toggle-decks').attributes['aria-expanded'], 'false');
  } finally { globalThis.document = previous; }
});

test('completed sessions stay available to finish; saved rest survives midnight without restarting due cards', () => {
  const now = new Date(2026, 9, 20, 12).getTime();
  const data = account(now, 'due');
  data.study.session = rateCard(revealAnswer(data.study.session), 'again');
  // The card is still due: completion must not silently start a new queue.
  assert.equal(restoreAccountStudy(data, now).session.index, 1);
  data.study.resting = true;
  validateAccountData(data);
  const restored = restoreAccountStudy(data, now + 86400_000);
  assert.equal(restored.resting, true);
  assert.equal(restored.session.index, 1);
  assert.equal(restored.session.choiceSeed, data.study.session.choiceSeed);
  data.study.resting = 'true';
  assert.throws(() => validateAccountData(data), /invalid study/);
  data.study.resting = true; data.study.session.index = 0; data.study.session.ratings = [];
  assert.throws(() => validateAccountData(data), /invalid study/);
});

test('compact progress keeps expansion state; completion groups ratings, goal and canonical rewards for both modes', () => {
  const previous = globalThis.document; const elements = nodes();
  globalThis.document = { getElementById: id => elements.get(id) };
  try {
    for (const kidsMode of [false, true]) {
      const now = Date.now(); const data = account(now);
      data.preferences.kidsMode = kidsMode;
      const state = { ...data, activeDeckId: data.decks[0].id, view: 'study', session: data.study.session };
      state.gamification = { points: 10, todayShortSessions: 1, week: [], badges: [], sessionReward: 10, rewardSeed: state.session.choiceSeed };
      elements.get('learning-details').open = true;
      renderApp(state, now);
      assert.equal(elements.get('learning-details').open, true);
      assert.doesNotMatch(elements.get('learning-progress').innerHTML, /consistency-week|achievement-list/);
      assert.match(elements.get('learning-history').innerHTML, /consistency-week|achievement-list/);
      assert.equal(elements.get('completion-details').hidden, true);
      assert.equal(elements.get('study-actions').attributes['data-interactive'], 'true');
      state.session = rateCard(revealAnswer(state.session), 'again');
      renderApp(state, now);
      assert.equal(elements.get('card-text').textContent, 'You’re done!');
      assert.match(elements.get('completion-details').innerHTML, /Goal complete!/);
      assert.ok(elements.get('completion-details').innerHTML.includes(kidsMode ? 'Help me' : 'Couldn’t recall'));
      assert.match(elements.get('session-reward').textContent, kidsMode ? /\+10 stars/ : /\+10 points/);
      assert.equal(elements.get('deck-session-summary').hidden, true);
      assert.match(elements.get('study-actions').innerHTML, /class="button primary" data-action="finish"/);
      assert.equal(elements.get('study-actions').attributes['data-interactive'], 'false');
      state.resting = true; renderApp(state, now);
      assert.equal(elements.get('card-text').textContent, 'See you next time!');
      assert.equal(elements.get('session-reward').hidden, true);
      assert.equal(elements.get('completion-details').hidden, true);
    }
  } finally { globalThis.document = previous; }
});

test('empty sessions do not claim completion rewards or offer Finish for now', () => {
  const previous = globalThis.document; const elements = nodes();
  globalThis.document = { getElementById: id => elements.get(id) };
  try {
    const data = newAccountData();
    const session = createStudySession(data.decks, data.decks[0].id, data.preferences);
    renderApp({ ...data, activeDeckId: data.decks[0].id, session, view: 'study' });
    assert.doesNotMatch(elements.get('study-actions').innerHTML, /Finish for now/);
    assert.equal(elements.get('session-reward').hidden, true);
  } finally { globalThis.document = previous; }
});
