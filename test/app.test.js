import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sampleDecks } from '../src/data/sample-decks.js';
import { newAccountData, validateAccountData } from '../src/domain/account-data.js';
import { createCard } from '../src/domain/library.js';
import { scheduleReview } from '../src/domain/review-schedule.js';
import { isDifficult } from '../src/domain/difficult-cards.js';

test('learning controller saves atomically through an injected adapter and preserves progress across navigation', async () => {
  const elements = new Map([...readFileSync(new URL('../index.html', import.meta.url), 'utf8').matchAll(/id="([^"]+)"/g)].map(([, id]) => [id, {
    value: '', listeners: {}, attributes: {}, classList: { toggle() {} }, focus() {},
    setAttribute(name, value) { this.attributes[name] = value; },
    addEventListener(type, fn) { this.listeners[type] = fn; },
    showModal() { this.open = true; }, close() { this.open = false; this.listeners.close?.(); }
  }]));
  const previous = Object.fromEntries(['document', 'localStorage', 'fetch', 'setInterval', 'speechSynthesis', 'SpeechSynthesisUtterance', 'FormData', 'confirm'].map(key => [key, globalThis[key]]));
  const first = { user: { id: 'one', username: 'alex', name: 'Alex' }, csrf: 'token', revision: 0, data: newAccountData(sampleDecks.slice(0, 3)) };
  let remote = structuredClone(first);
  let failWrites = false;
  let loggedIn = true;
  let refresh;
  const spoken = [];
  const recordedEvents = [];
  let keydown;
  const respond = (status, result) => ({ ok: status < 400, status, json: async () => structuredClone(result) });
  globalThis.document = { documentElement: { lang: 'en', setAttribute() {} }, getElementById: id => {
    assert.ok(elements.has(id), `Unknown element: ${id}`); return elements.get(id);
  }, querySelector(selector) { assert.equal(selector, 'dialog[open]'); return [...elements.values()].find(element => element.open) || null; },
  addEventListener(type, callback) { if (type === 'keydown') keydown = callback; } };
  globalThis.localStorage = { getItem: () => null };
  globalThis.confirm = () => true;
  globalThis.setInterval = fn => { refresh = fn; };
  globalThis.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  globalThis.speechSynthesis = { speak: utterance => spoken.push(utterance), cancel() {} };
  globalThis.fetch = async (url, options) => {
    if (!loggedIn) return respond(401, { error: 'Sign in' });
    if (url === '/api/session') return respond(200, remote);
    if (url.startsWith('/api/statistics?')) return respond(200, { startedAt: Date.now(), daily: [], history: [], nextCursor: null, workload: remote.data.decks });
    if (url === '/api/logout') { loggedIn = false; return respond(200, { ok: true }); }
    assert.equal(url, '/api/data');
    assert.equal(options.headers['X-CSRF-Token'], 'token');
    if (failWrites) return respond(500, { error: 'Could not save' });
    const values = JSON.parse(options.body);
    if (values.revision !== remote.revision) return respond(409, { error: 'Your account changed on another device.' });
    if (remote.data.decks[0].cards[0]?.id === 'kid-0' && remote.data.decks[0].cards[0].review?.difficultyResetAtReview === 0) {
      assert.equal(values.data.decks[0].cards[0].review.difficultyResetAtReview, 0, 'The next save must keep canonical server metadata.');
    }
    if (values.reviewEvent) {
      assert.equal(values.reviewEvent.rating, values.data.study.session.ratings.at(-1).rating);
      recordedEvents.push(values.reviewEvent);
      if (values.reviewEvent.cardId === 'kid-0') values.data.decks[0].cards[0].review.difficultyResetAtReview = 0;
    }
    remote = { ...remote, revision: remote.revision + 1, data: values.data };
    return respond(200, { revision: remote.revision, data: remote.data });
  };
  const action = (selector, dataset) => elements.get('study-actions').listeners.click({ target: { closest: requested => requested === selector ? { dataset } : null } });
  const settle = () => new Promise(resolve => setImmediate(resolve));
  try {
    const { mountLearning } = await import('../src/modules/learning/learning.js');
    const { createAccountApi } = await import('../src/storage/account-api.js');
    const controller = await mountLearning({ repository: createAccountApi(), loadSamples: async () => sampleDecks });
    await controller.activate();
    assert.equal(elements.get('app-shell').hidden, false);
    assert.match(elements.get('schedule-info').textContent, /5 of 5 cards due now/);
    assert.equal(elements.get('account-kids-mode').hidden, true);
    elements.get('open-settings').listeners.click();
    assert.equal(elements.get('pref-kids-mode').checked, false);
    assert.equal(elements.get('pref-session-goal').value, '1');
    elements.get('pref-kids-mode').checked = true;
    elements.get('cancel-settings').listeners.click();
    assert.equal(remote.data.preferences.kidsMode, false);
    assert.equal(elements.get('account-kids-mode').hidden, true);
    elements.get('open-settings').listeners.click();
    assert.equal(elements.get('pref-kids-mode').checked, false);
    elements.get('pref-kids-mode').checked = true;
    failWrites = true;
    await elements.get('settings-form').listeners.submit({ preventDefault() {} });
    assert.equal(remote.data.preferences.kidsMode, false);
    assert.equal(elements.get('settings').open, true);
    assert.equal(elements.get('account-kids-mode').hidden, true);
    failWrites = false;
    elements.get('pref-session-goal').value = '2';
    await elements.get('settings-form').listeners.submit({ preventDefault() {} });
    assert.equal(remote.data.preferences.kidsMode, true);
    assert.equal(remote.data.preferences.dailySessionGoal, 2);
    assert.match(elements.get('learning-progress').innerHTML, /0 \/ 2 short sessions/);
    assert.equal(elements.get('account-kids-mode').hidden, false);
    await elements.get('refresh-account').listeners.click();
    assert.equal(elements.get('account-kids-mode').hidden, false);
    assert.match(elements.get('review-label').textContent, /Help me/);
    assert.match(elements.get('okay-label').textContent, /Almost/);
    assert.match(elements.get('known-label').textContent, /Got it/);
    elements.get('open-settings').listeners.click();
    elements.get('pref-kids-mode').checked = false;
    await elements.get('settings-form').listeners.submit({ preventDefault() {} });
    assert.equal(elements.get('account-kids-mode').hidden, true);
    const initialDecks = remote.data.decks.length;
    await elements.get('add-sample-decks').listeners.click();
    assert.equal(remote.data.decks.length, initialDecks + 4);
    assert.equal(remote.data.decks.at(-1).cards[0].type, 'typed');
    await elements.get('add-sample-decks').listeners.click();
    assert.equal(remote.data.decks.length, initialDecks + 4);
    assert.match(elements.get('notice').textContent, /already/);
    const initialRevision = remote.revision;
    elements.get('read-aloud').listeners.click();
    assert.equal(spoken[0].text, elements.get('card-text').textContent);
    action('[data-rating]', { rating: 'good' }); await settle();
    assert.equal(remote.revision, initialRevision);
    action('[data-action]', { action: 'reveal' }); await settle();
    assert.equal(remote.data.study.session.revealed, true);
    for (const id of ['workspace-backup-dialog', 'pwa-install-dialog']) {
      elements.get(id).showModal();
      const beforeModal = structuredClone(remote);
      for (const key of ['1', '2', '3', ' ']) keydown({ key, code: key === ' ' ? 'Space' : 'Digit' + key, target: { tagName: 'DIALOG' }, preventDefault() {} });
      await settle();
      await refresh();
      assert.deepEqual(remote, beforeModal, `${id} must block rating, flipping and background refresh`);
      assert.equal(controller.canLeave(), false);
      elements.get(id).close();
    }
    failWrites = true;
    action('[data-rating]', { rating: 'good' }); await settle();
    assert.match(elements.get('notice').textContent, /Could not save/);
    assert.equal(elements.get('progress').value, 0);
    assert.equal(remote.data.decks[0].cards[0].review, undefined);
    assert.equal(recordedEvents.length, 0);
    failWrites = false;
    action('[data-rating]', { rating: 'good' }); await settle();
    assert.equal(remote.data.decks[0].cards[0].review.lastRating, 'good');
    assert.equal(elements.get('progress').value, 1);
    assert.equal(remote.data.study.session.index, 1);
    assert.equal(recordedEvents.length, 1);
    assert.equal(recordedEvents[0].cardId, remote.data.decks[0].cards[0].id);
    assert.equal(recordedEvents[0].reviewedAt, remote.data.decks[0].cards[0].review.lastReviewedAt);
    assert.equal(recordedEvents[0].timezoneOffset, new Date(recordedEvents[0].reviewedAt).getTimezoneOffset());
    const beforeStatistics = structuredClone(remote);
    await elements.get('open-statistics').listeners.click();
    assert.equal(elements.get('statistics').open, true);
    assert.match(elements.get('stats-history').innerHTML, /No recorded reviews/);
    assert.deepEqual(remote, beforeStatistics);
    elements.get('close-statistics').listeners.click();
    assert.equal(elements.get('stats-history').innerHTML, '');
    remote.data.preferences.appearance = 'dark'; remote.revision++;
    await refresh();
    assert.equal(elements.get('progress').value, 1);
    remote.revision++;
    action('[data-action]', { action: 'reveal' }); await settle();
    assert.match(elements.get('notice').textContent, /another device/);
    assert.equal(elements.get('card-side').textContent, 'QUESTION');
    await elements.get('refresh-account').listeners.click();
    remote.data.decks[0].cards = [
      createCard('Capital: {{Paris}}', '', 'cloze', { type: 'cloze' }),
      createCard('What is shown?', 'A pixel', 'image', { type: 'image', imageData: 'data:image/png;base64,AAAA', imageAlt: 'A pixel', imageSide: 'question' }),
      createCard('Capital?', 'Paris', 'typed', { type: 'typed' }),
      createCard('Choose the capitals', '', 'choice', { type: 'choice', choices: ['Paris', 'Sydney', 'Tokyo'], correctChoices: [0, 2], explanation: 'Paris and Tokyo are capitals. Sydney is not the capital of Australia.' })
    ];
    remote.data.study = null; remote.revision++;
    await elements.get('refresh-account').listeners.click();
    assert.equal(elements.get('card-text').textContent, 'Capital: […]');
    elements.get('read-aloud').listeners.click();
    assert.equal(spoken.at(-1).text, 'Capital: […]');
    action('[data-action]', { action: 'reveal' }); await settle();
    assert.equal(elements.get('card-text').textContent, 'Capital: Paris');
    action('[data-rating]', { rating: 'good' }); await settle();
    assert.equal(elements.get('card-image').hidden, false);
    action('[data-action]', { action: 'reveal' }); await settle();
    assert.equal(elements.get('card-image').hidden, true);
    action('[data-rating]', { rating: 'good' }); await settle();
    assert.equal(elements.get('typed-form').hidden, false);
    elements.get('typed-answer').value = ' paris ';
    elements.get('typed-answer').listeners.input({ target: elements.get('typed-answer') });
    failWrites = true;
    elements.get('typed-form').listeners.submit({ preventDefault() {} }); await settle();
    assert.equal(elements.get('typed-answer').value, ' paris ');
    assert.equal(remote.data.study.session.revealed, false);
    failWrites = false;
    elements.get('typed-form').listeners.submit({ preventDefault() {} }); await settle();
    assert.match(elements.get('typed-feedback').textContent, /Correct!/);
    assert.equal(remote.data.study.session.revealed, true);
    assert.equal(remote.data.study.session.index, 2); // Checking does not rate the card.
    action('[data-rating]', { rating: 'good' }); await settle();
    assert.equal(elements.get('choice-form').hidden, false);
    assert.equal(elements.get('choice-explanation').hidden, true);
    assert.match(elements.get('choice-options').innerHTML, /type="checkbox"/);
    const initialOptions = elements.get('choice-options').innerHTML;
    elements.get('choice-form').listeners.submit({ preventDefault() {} }); await settle();
    assert.equal(remote.data.study.session.revealed, false); // A selection is required to check.
    elements.get('choice-options').listeners.change({ target: { name: 'choice', value: '0', checked: true } });
    failWrites = true;
    elements.get('choice-form').listeners.submit({ preventDefault() {} }); await settle();
    assert.equal(remote.data.study.session.revealed, false);
    assert.equal(elements.get('choice-options').innerHTML, initialOptions);
    failWrites = false;
    elements.get('choice-form').listeners.submit({ preventDefault() {} }); await settle();
    assert.match(elements.get('choice-feedback').textContent, /Not quite.*Paris.*Tokyo/);
    assert.match(elements.get('choice-explanation').textContent, /Paris and Tokyo are capitals/);
    assert.equal(remote.data.study.session.index, 3);
    assert.equal(remote.data.decks[0].cards[3].review, undefined);
    action('[data-action]', { action: 'reveal' }); await settle(); // Show the question again.
    elements.get('choice-options').listeners.change({ target: { name: 'choice', value: '2', checked: true } });
    elements.get('choice-options').listeners.change({ target: { name: 'choice', value: '2', checked: false } });
    elements.get('choice-options').listeners.change({ target: { name: 'choice', value: '1', checked: true } });
    elements.get('choice-form').listeners.submit({ preventDefault() {} }); await settle();
    assert.match(elements.get('choice-feedback').textContent, /Not quite/);
    action('[data-action]', { action: 'reveal' }); await settle();
    elements.get('choice-options').listeners.change({ target: { name: 'choice', value: '1', checked: false } });
    elements.get('choice-options').listeners.change({ target: { name: 'choice', value: '2', checked: true } });
    elements.get('choice-form').listeners.submit({ preventDefault() {} }); await settle();
    assert.match(elements.get('choice-feedback').textContent, /Correct!/);
    action('[data-rating]', { rating: 'good' }); await settle();
    assert.equal(remote.data.decks[0].cards[3].review.lastRating, 'good');
    // Editing deck metadata must not restart the session or lose card schedules.
    globalThis.FormData = class { constructor(form) { this.values = form.testValues; } get(key) { return this.values[key]; } getAll(key) { return this.values[key] || []; } };
    const submitEditor = () => elements.get('editor-form').listeners.submit({ preventDefault() {}, currentTarget: elements.get('editor-form') });
    // Edit a multi-answer card and verify that form selections and explanation save together.
    const answerLabel = {};
    elements.get('editor-form').elements = { type: { value: 'choice' }, answer: { closest: () => answerLabel }, choices: {}, imageAlt: {} };
    for (const id of ['choice-fields', 'cloze-help', 'typed-help', 'image-fields']) elements.set(id, {});
    elements.get('cards-list').listeners.click({ target: { closest: selector => selector === '[data-edit]' ? { dataset: { edit: 'choice' } } : null } });
    assert.match(elements.get('editor-fields').innerHTML, /name="correctChoices" value="2" checked/);
    elements.get('editor-form').testValues = { type: 'choice', question: 'Choose capitals', answer: '', choices: 'Paris\nSydney\nTokyo', correctChoices: [], explanation: ' Updated explanation ', tags: 'Geography, capitals' };
    const beforeCardEdit = structuredClone(remote.data);
    await submitEditor();
    assert.deepEqual(remote.data, beforeCardEdit);
    assert.equal(elements.get('editor').open, true);
    elements.get('editor-form').testValues.correctChoices = ['0', '2'];
    await submitEditor();
    assert.deepEqual(remote.data.decks[0].cards[3].correctChoices, [0, 2]);
    assert.equal(remote.data.decks[0].cards[3].shuffleChoices, false);
    assert.equal(remote.data.decks[0].cards[3].explanation, 'Updated explanation');
    assert.deepEqual(remote.data.decks[0].cards[3].tags, ['geography', 'capitals']);
    assert.equal(remote.data.decks[0].cards[3].review.lastRating, 'good');
    validateAccountData(remote.data);
    const beforeEdit = structuredClone(remote.data);
    elements.get('edit-deck').listeners.click();
    assert.equal(elements.get('editor-title').textContent, 'Edit deck');
    assert.match(elements.get('editor-fields').innerHTML, /Everyday science/);
    elements.get('editor-form').testValues = { name: ' ', description: '' };
    await submitEditor();
    assert.equal(elements.get('editor').open, true);
    assert.deepEqual(remote.data, beforeEdit);
    elements.get('editor-form').testValues = { name: ' Updated science ', description: ' My description ' };
    failWrites = true; await submitEditor();
    assert.equal(elements.get('editor').open, true);
    assert.deepEqual(remote.data, beforeEdit);
    failWrites = false; await submitEditor();
    assert.equal(elements.get('editor').open, false);
    assert.equal(remote.data.decks[0].name, 'Updated science');
    assert.equal(remote.data.decks[0].description, 'My description');
    assert.deepEqual(remote.data.decks[0].cards, beforeEdit.decks[0].cards);
    assert.deepEqual(remote.data.study, beforeEdit.study);
    // Cancel and failed deletes leave the current deck intact.
    const beforeDelete = structuredClone(remote.data);
    globalThis.confirm = message => { assert.match(message, /Updated science.*4.*cannot be undone/); return false; };
    await elements.get('delete-deck').listeners.click();
    assert.deepEqual(remote.data, beforeDelete);
    globalThis.confirm = () => true;
    failWrites = true; await elements.get('delete-deck').listeners.click();
    assert.deepEqual(remote.data, beforeDelete);
    assert.equal(elements.get('deck-title').textContent, 'Updated science');
    failWrites = false; await elements.get('delete-deck').listeners.click();
    assert.equal(remote.data.decks.length, beforeDelete.decks.length - 1);
    assert.equal(remote.data.study.activeDeckId, remote.data.decks[0].id);
    assert.equal(remote.data.study.session.index, 0);
    validateAccountData(remote.data);
    // Deleting the last deck creates an empty replacement in the same save.
    remote.data.decks = [remote.data.decks[0]]; remote.data.study = null; remote.revision++;
    await elements.get('refresh-account').listeners.click();
    const lastDeckId = remote.data.decks[0].id;
    globalThis.confirm = message => { assert.match(message, /new empty deck/); return true; };
    await elements.get('delete-deck').listeners.click();
    assert.equal(remote.data.decks.length, 1);
    assert.notEqual(remote.data.decks[0].id, lastDeckId);
    assert.deepEqual(remote.data.decks[0].cards, []);
    validateAccountData(remote.data);
    // File import previews first, saves atomically, and preserves the active study session.
    const beforeFileImport = structuredClone(remote.data);
    elements.get('open-transfer').listeners.click();
    const csv = 'question,answer\n"Imported question","Imported answer"';
    elements.get('transfer-file').files = [{ name: 'cards.csv', size: csv.length, text: async () => csv }];
    await elements.get('transfer-file').listeners.change();
    assert.deepEqual(remote.data, beforeFileImport);
    assert.match(elements.get('transfer-preview').textContent, /1 deck\(s\) with 1 card/);
    failWrites = true;
    await elements.get('transfer-import-form').listeners.submit({ preventDefault() {} });
    assert.deepEqual(remote.data, beforeFileImport);
    assert.equal(elements.get('transfer-dialog').open, true);
    assert.equal(elements.get('transfer-import-submit').disabled, false);
    failWrites = false;
    await elements.get('transfer-import-form').listeners.submit({ preventDefault() {} });
    assert.equal(remote.data.decks.length, 2);
    assert.deepEqual(remote.data.study, beforeFileImport.study);
    assert.equal(remote.data.decks[1].cards[0].question, 'Imported question');
    assert.equal(elements.get('transfer-dialog').open, false);
    validateAccountData(remote.data);
    // Practice modes work at the daily limit and never change review schedules/statistics.
    const practiceNow = Date.now();
    remote.data.decks[0].cards = [
      createCard('New biology?', 'A', 'practice-new', { tags: ['biology'] }),
      scheduleReview(createCard('Missed biology?', 'B', 'practice-missed', { tags: ['biology', 'exam'] }), 'again', practiceNow),
      scheduleReview(createCard('Known physics?', 'C', 'practice-known', { tags: ['physics'] }), 'good', practiceNow)
    ];
    remote.data.preferences.dailyLimit = 1; remote.data.study = null; remote.revision++;
    await elements.get('refresh-account').listeners.click();
    assert.equal(elements.get('card-side').textContent, 'DAILY LIMIT REACHED');
    const practiceDecks = structuredClone(remote.data.decks);
    const reviewCount = recordedEvents.length;
    elements.get('open-custom-study').listeners.click();
    elements.get('custom-mode').value = 'cram'; elements.get('custom-mode').listeners.change();
    assert.equal(elements.get('custom-start').disabled, false);
    failWrites = true;
    await elements.get('custom-study-form').listeners.submit({ preventDefault() {} });
    assert.equal(elements.get('custom-study').open, true);
    assert.equal(remote.data.study, null);
    failWrites = false;
    await elements.get('custom-study-form').listeners.submit({ preventDefault() {} });
    assert.equal(remote.data.study.session.mode, 'cram');
    assert.equal(remote.data.study.session.cardIds.length, 3);
    action('[data-action]', { action: 'reveal' }); await settle();
    assert.match(elements.get('study-actions').innerHTML, /schedule unchanged/);
    failWrites = true; action('[data-rating]', { rating: 'good' }); await settle();
    assert.equal(remote.data.study.session.index, 0);
    failWrites = false; action('[data-rating]', { rating: 'good' }); await settle();
    assert.equal(remote.data.study.session.index, 1);
    await elements.get('refresh-account').listeners.click();
    assert.equal(remote.data.study.session.index, 1);
    assert.match(elements.get('schedule-info').textContent, /Cram all cards/);
    for (let index = 0; index < 2; index++) {
      action('[data-action]', { action: 'reveal' }); await settle();
      action('[data-rating]', { rating: 'good' }); await settle();
    }
    assert.equal(elements.get('card-side').textContent, 'SESSION COMPLETE');
    assert.equal(elements.get('card-text').textContent, 'You’re done!');
    assert.match(elements.get('study-actions').innerHTML, /Finish for now/);
    failWrites = true;
    action('[data-action]', { action: 'finish' }); await settle();
    assert.notEqual(remote.data.study.resting, true);
    assert.equal(elements.get('card-text').textContent, 'You’re done!');
    failWrites = false;
    action('[data-action]', { action: 'finish' }); await settle();
    assert.equal(remote.data.study.resting, true);
    assert.equal(elements.get('card-text').textContent, 'See you next time!');
    await refresh();
    assert.equal(elements.get('card-text').textContent, 'See you next time!');
    await elements.get('refresh-account').listeners.click();
    assert.equal(remote.data.study.resting, true);
    assert.equal(elements.get('card-text').textContent, 'See you next time!');
    assert.equal(remote.data.study.session.index, 3);
    assert.deepEqual(remote.data.decks, practiceDecks);
    assert.equal(recordedEvents.length, reviewCount);
    await elements.get('return-scheduled').listeners.click();
    assert.equal(remote.data.study.resting, false);
    assert.equal(remote.data.study.session.mode, 'due');
    assert.equal(elements.get('card-side').textContent, 'DAILY LIMIT REACHED');
    elements.get('open-custom-study').listeners.click(); elements.get('custom-mode').value = 'missed'; elements.get('custom-mode').listeners.change();
    await elements.get('custom-study-form').listeners.submit({ preventDefault() {} });
    assert.deepEqual(remote.data.study.session.cardIds, ['practice-missed']);
    elements.get('custom-study-form').testValues = { studyTags: ['biology'] };
    elements.get('open-custom-study').listeners.click(); elements.get('custom-mode').value = 'tags'; elements.get('custom-mode').listeners.change();
    await elements.get('custom-study-form').listeners.submit({ preventDefault() {} });
    assert.deepEqual(remote.data.study.session.tags, ['biology']);
    assert.deepEqual(remote.data.study.session.cardIds, ['practice-new', 'practice-missed']);
    await elements.get('refresh-account').listeners.click();
    assert.match(elements.get('schedule-info').textContent, /Study selected tags \(biology\)/);
    validateAccountData(remote.data);
    // Difficult cards can be filtered, practiced and rewritten without losing schedules.
    let hard = createCard('Hard question?', 'Answer', 'hard');
    for (let index = 0; index < 3; index++) hard = scheduleReview(hard, 'again', practiceNow + index);
    remote.data.decks[0].cards = [hard, createCard('Easy question?', 'Answer', 'easy')];
    remote.data.study = null; remote.revision++;
    await elements.get('refresh-account').listeners.click();
    assert.equal(elements.get('difficult-count').textContent, 1);
    await elements.get('view-difficult').listeners.click();
    assert.equal(remote.data.study.view, 'cards');
    assert.match(elements.get('cards-list').innerHTML, /Hard question/);
    assert.doesNotMatch(elements.get('cards-list').innerHTML, /Easy question/);
    await elements.get('practice-difficult').listeners.click();
    assert.equal(remote.data.study.session.mode, 'difficult');
    assert.deepEqual(remote.data.study.session.cardIds, ['hard']);
    const beforePractice = structuredClone(remote.data.decks);
    const beforePracticeEvents = recordedEvents.length;
    action('[data-action]', { action: 'reveal' }); await settle();
    action('[data-rating]', { rating: 'good' }); await settle();
    assert.deepEqual(remote.data.decks, beforePractice);
    assert.equal(recordedEvents.length, beforePracticeEvents);
    elements.get('editor-form').elements.type.value = 'basic';
    elements.get('cards-list').listeners.click({ target: { closest: selector => selector === '[data-edit]' ? { dataset: { edit: 'hard' } } : null } });
    assert.match(elements.get('editor-fields').innerHTML, /name="resetDifficulty"/);
    elements.get('editor-form').testValues = { type: 'basic', question: 'A clearer single-fact question?', answer: 'Answer', resetDifficulty: 'on' };
    failWrites = true; await submitEditor();
    assert.equal(isDifficult(remote.data.decks[0].cards[0]), true);
    assert.equal(elements.get('editor').open, true);
    failWrites = false; await submitEditor();
    assert.equal(isDifficult(remote.data.decks[0].cards[0]), false);
    assert.equal(remote.data.decks[0].cards[0].review.dueAt, hard.review.dueAt);
    assert.equal(remote.data.decks[0].cards[0].review.reviews, hard.review.reviews);
    assert.equal(elements.get('difficult-panel').hidden, true);
    assert.equal(recordedEvents.length, beforePracticeEvents);
    validateAccountData(remote.data);
    // Kids wording changes labels and feedback, never the saved rating/schedule semantics.
    remote.data.preferences.kidsMode = true; remote.data.preferences.dailyLimit = 0;
    remote.data.decks[0].cards = Array.from({ length: 4 }, (_, index) => createCard(`Learning ${index}?`, `Answer ${index}`, `kid-${index}`));
    remote.data.study = null; remote.revision++;
    await elements.get('refresh-account').listeners.click();
    const kidsEvents = recordedEvents.length;
    for (const [index, rating] of ['again', 'okay', 'good'].entries()) {
      action('[data-action]', { action: 'reveal' }); await settle();
      assert.match(elements.get('study-actions').innerHTML, /Help me/);
      assert.match(elements.get('study-actions').innerHTML, /Almost/);
      assert.match(elements.get('study-actions').innerHTML, /Got it/);
      assert.doesNotMatch(elements.get('study-actions').innerHTML, /Couldn’t recall|Partly recalled/);
      if (index === 0) {
        failWrites = true; action('[data-rating]', { rating }); await settle();
        assert.equal(elements.get('study-encouragement').hidden, true);
        assert.equal(remote.data.study.session.index, 0);
        assert.equal(recordedEvents.length, kidsEvents);
        failWrites = false;
      }
      action('[data-rating]', { rating }); await settle();
      assert.equal(remote.data.decks[0].cards[index].review.lastRating, rating);
      assert.equal(remote.data.decks[0].cards[index].review.intervalMinutes, [10, 1440, 4320][index]);
      assert.equal(recordedEvents.at(-1).rating, rating);
      assert.equal(elements.get('study-encouragement').hidden, false);
      assert.match(elements.get('study-encouragement').textContent, [/Let’s try again/, /You’re learning this/, /You got it/][index]);
    }
    assert.equal(recordedEvents.length, kidsEvents + 3);
    await elements.get('open-statistics').listeners.click();
    assert.equal(elements.get('stats-again-heading').textContent, 'Help me');
    elements.get('close-statistics').listeners.click();
    elements.get('open-settings').listeners.click();
    assert.match(elements.get('pref-again-label').textContent, /Help me/);
    elements.get('pref-kids-mode').checked = false;
    await elements.get('settings-form').listeners.submit({ preventDefault() {} });
    assert.equal(remote.data.study.session.index, 3);
    assert.equal(elements.get('study-encouragement').hidden, true);
    action('[data-action]', { action: 'reveal' }); await settle();
    assert.match(elements.get('study-actions').innerHTML, /Couldn’t recall/);
    const beforeNavigation = structuredClone(remote);
    assert.equal(controller.canLeave(), true);
    controller.deactivate();
    assert.equal(elements.get('app-shell').hidden, true);
    assert.deepEqual(remote, beforeNavigation);
    await controller.activate();
    assert.equal(elements.get('app-shell').hidden, false);
    assert.equal(remote.data.study.session.index, 3);
    elements.get('open-settings').listeners.click();
    assert.equal(controller.canLeave(), false);
    elements.get('cancel-settings').listeners.click();
    assert.equal(controller.canLeave(), true);
    controller.deactivate();
  } finally {
    for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete globalThis[key]; else globalThis[key] = value; }
  }
});
