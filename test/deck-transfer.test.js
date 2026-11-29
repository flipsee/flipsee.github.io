import test from 'node:test';
import assert from 'node:assert/strict';
import { createCard, createDeck, isLibrary } from '../src/domain/library.js';
import { sampleDecks } from '../src/data/sample-decks.js';
import { scheduleReview } from '../src/domain/review-schedule.js';
import { parseCsv, readDeckFile, exportDeckFile, decksForImport, MAX_TRANSFER_BYTES } from '../src/storage/deck-transfer.js';
import { connectDeckTransfer, downloadDeckFile } from '../src/ui/deck-transfer.js';
import { readFileSync } from 'node:fs';

const content = decks => decks.map(deck => ({ name: deck.name, description: deck.description, cards: deck.cards.map(({ id, ...card }) => card) }));

test('CSV handles BOM, Unicode, CRLF, quoted commas, escaped quotes and multiline fields', () => {
  const text = '\uFEFFfront,back\r\n"Say \"\"hello\"\", please","First line\nSecond line: café"\r\n';
  assert.deepEqual(parseCsv(text), [['front', 'back'], ['Say "hello", please', 'First line\nSecond line: café']]);
  const decks = readDeckFile(text, 'csv', 'Languages');
  assert.equal(decks[0].name, 'Languages');
  assert.equal(decks[0].cards[0].answer, 'First line\nSecond line: café');
  for (const malformed of ['question,answer\n"unclosed,value', 'question,answer\n"closed"extra,value', 'question,answer\nbad"quote,value', 'question,answer\nQ,A,extra']) {
    assert.throws(() => readDeckFile(malformed, 'csv'), /CSV/);
  }
});

test('CSV and JSON round trip every card type, images, multiple answers, explanations and schedules', () => {
  const decks = readDeckFile(exportDeckFile(sampleDecks).text, 'json');
  decks[0].cards[0] = scheduleReview(decks[0].cards[0], 'good', 1000);
  decks.push({ ...createDeck('Empty deck', 'Keep me too'), cards: [] });
  for (const format of ['csv', 'json']) {
    const exported = exportDeckFile(decks, format);
    const imported = readDeckFile(exported.text, format);
    assert.ok(isLibrary(imported));
    assert.deepEqual(content(imported), content(decks));
    assert.notEqual(imported[0].id, decks[0].id);
    assert.notEqual(imported[0].cards[0].id, decks[0].cards[0].id);
    assert.equal(imported.at(-1).cards.length, 0);
    const fresh = readDeckFile(exportDeckFile(decks, format, false).text, format);
    assert.equal(fresh[0].cards[0].review, undefined);
  }
  const shared = decksForImport(decks);
  assert.equal(shared[0].cards[0].review, undefined);
  assert.ok(decksForImport(decks, true)[0].cards[0].review);
  assert.ok(decks[0].cards[0].review);
});

test('CSV export protects spreadsheet formulas and restores literal text exactly', () => {
  const deck = createDeck('=Deck', '+Description');
  deck.cards = ['=SUM(A1:A2)', '+plus', '-minus', '@name', "'literal", '  =formula'].map(value => createCard(value, value));
  const exported = exportDeckFile([deck], 'csv');
  assert.match(exported.text, /"'=SUM\(A1:A2\)"/);
  assert.deepEqual(content(readDeckFile(exported.text, 'csv')), content([deck]));
  const ordinary = readDeckFile("question,answer\n'keep,=literal", 'csv');
  assert.equal(ordinary[0].cards[0].question, "'keep");
  assert.equal(ordinary[0].cards[0].answer, '=literal');
});

test('CSV groups decks, preserves distinct exported decks with matching names, and rejects malformed imports atomically', () => {
  const grouped = readDeckFile('deck,description,question,answer\nOne,First,Q,A\nTwo,Second,Q2,A2\nOne,First,Q3,A3', 'csv');
  assert.deepEqual(grouped.map(deck => deck.cards.length), [2, 1]);
  grouped[1].name = grouped[0].name;
  assert.equal(readDeckFile(exportDeckFile(grouped, 'csv').text, 'csv').length, 2);
  for (const invalid of [
    'question,answer\n', 'bad,headers\nQ,A', 'question,question\nQ,A',
    'question,answer\nQ,A\nBlank,',
    'deck,description,question,answer\nA,First,Q,A\nA,Different,Q,A',
    'type,question,answer,choices,correct_choices\nchoice,Q,A,not-json,[1]',
    'type,question,answer,choices,correct_choices\nchoice,Q,A,"[""A"",""B""]",[3]',
    'type,question,answer,choices,correct_choices\nchoice,Q,A,"[""A"",""B""]","[0,1]"',
    'type,question,answer,image_data\nimage,Q,A,javascript:bad',
    'question,answer,review\nQ,A,{}'
  ]) assert.throws(() => readDeckFile(invalid, 'csv'));
  assert.throws(() => readDeckFile('x'.repeat(MAX_TRANSFER_BYTES + 1), 'csv'), /10 MB/);
  assert.throws(() => readDeckFile('question,answer\n' + 'Q,A\n'.repeat(10001), 'csv'), /10,000/);
  for (const text of ['{bad', '{}', '{"format":"still-decks","version":2,"decks":[]}', '{"format":"still-decks","version":1,"decks":[{}]}']) assert.throws(() => readDeckFile(text, 'json'));
  assert.throws(() => readDeckFile('Q,A', 'txt'), /CSV or JSON/);
});

test('CSV imports advanced card fields using one-based answer indices', () => {
  const rows = [
    ['type', 'question', 'answer', 'choices', 'correct_choices', 'shuffle_choices', 'explanation'],
    ['choice', 'Pick two', '', '["A","B","C"]', '[1,3]', 'false', 'A and C.'],
    ['cloze', 'The answer is {{hidden}}.', '', '', '', '', '']
  ];
  const text = rows.map(row => row.map(value => '"' + value.replace(/"/g, '""') + '"').join(',')).join('\n');
  const cards = readDeckFile(text, 'csv')[0].cards;
  assert.deepEqual(cards[0].correctChoices, [0, 2]);
  assert.equal(cards[0].shuffleChoices, false);
  assert.equal(cards[0].explanation, 'A and C.');
  assert.equal(cards[1].answer, 'The answer is hidden.');
});

test('file import previews, handles errors and retries, and ignores reads completed after dialog close', async () => {
  const previous = globalThis.document;
  const elements = new Map([...readFileSync(new URL('../index.html', import.meta.url), 'utf8').matchAll(/id="([^"]+)"/g)].map(([, id]) => [id, {
    listeners: {}, addEventListener(type, fn) { this.listeners[type] = fn; },
    showModal() { this.open = true; }, close() { this.open = false; this.listeners.close?.(); }
  }]));
  globalThis.document = { getElementById: id => elements.get(id) };
  const $ = id => elements.get(id);
  let current = { decks: [createDeck('Existing')] }; let fail = false; let imported = null;
  const text = 'question,answer\nQ,A';
  const event = { preventDefault() {} };
  try {
    connectDeckTransfer({ getState: () => current, stopSpeech() {}, onImport: async decks => { if (fail) throw new Error('Offline'); imported = decks; } });
    $('open-transfer').listeners.click();
    $('transfer-file').files = [{ name: 'test.csv', size: text.length, text: async () => text }];
    await $('transfer-file').listeners.change();
    assert.equal(imported, null);
    assert.match($('transfer-preview').textContent, /1 deck\(s\) with 1 card/);
    fail = true; await $('transfer-import-form').listeners.submit(event);
    assert.match($('transfer-error').textContent, /Offline/);
    assert.equal($('transfer-import-submit').disabled, false);
    fail = false; await $('transfer-import-form').listeners.submit(event);
    assert.equal(imported[0].cards[0].question, 'Q');
    assert.equal($('transfer-dialog').open, false);
    $('open-transfer').listeners.click();
    const backup = [{ ...createDeck('Reviewed'), cards: [scheduleReview(createCard('Saved?', 'Yes'), 'good', 1000)] }];
    const json = exportDeckFile(backup).text;
    $('transfer-file').files = [{ name: 'backup.json', size: json.length, text: async () => json }];
    await $('transfer-file').listeners.change();
    await $('transfer-import-form').listeners.submit(event);
    assert.equal(imported[0].cards[0].review, undefined);
    $('open-transfer').listeners.click();
    $('transfer-file').files = [{ name: 'backup.json', size: json.length, text: async () => json }];
    await $('transfer-file').listeners.change();
    $('transfer-keep-reviews').checked = true;
    await $('transfer-import-form').listeners.submit(event);
    assert.deepEqual(imported[0].cards[0].review, backup[0].cards[0].review);
    $('open-transfer').listeners.click();
    let complete;
    $('transfer-file').files = [{ name: 'slow.csv', size: 10, text: () => new Promise(resolve => { complete = resolve; }) }];
    const pending = $('transfer-file').listeners.change();
    $('transfer-dialog').close(); complete(text); await pending;
    assert.equal($('transfer-preview').textContent, '');
    assert.equal($('transfer-import-submit').disabled, true);
    $('open-transfer').listeners.click();
    $('transfer-file').files = [{ name: 'account.csv', size: 10, text: () => new Promise(resolve => { complete = resolve; }) }];
    const oldAccountRead = $('transfer-file').listeners.change();
    current = { decks: [createDeck('Another account')] };
    complete(text); await oldAccountRead;
    assert.equal($('transfer-preview').textContent, '');
    current = null;
  } finally { globalThis.document = previous; }
});

test('download creates a named UTF-8 file and releases its temporary URL', async () => {
  const previous = { document: globalThis.document, create: URL.createObjectURL, revoke: URL.revokeObjectURL, timeout: globalThis.setTimeout };
  let blob; let downloaded = false; let removed = false; let revoked;
  const anchor = { click() { downloaded = true; }, remove() { removed = true; } };
  globalThis.document = { createElement: () => anchor, body: { append() {} } };
  URL.createObjectURL = value => { blob = value; return 'blob:test'; };
  URL.revokeObjectURL = value => { revoked = value; };
  globalThis.setTimeout = fn => fn();
  try {
    const file = exportDeckFile([{ ...createDeck('Test'), cards: [createCard('Q', 'A')] }], 'csv');
    downloadDeckFile(file, 'My/deck');
    assert.equal(anchor.download, 'My-deck.csv');
    assert.equal(downloaded, true); assert.equal(removed, true); assert.equal(revoked, 'blob:test');
    assert.match(await blob.text(), /question/);
    const elements = new Map([...readFileSync(new URL('../index.html', import.meta.url), 'utf8').matchAll(/id="([^"]+)"/g)].map(([, id]) => [id, {
      listeners: {}, addEventListener(type, fn) { this.listeners[type] = fn; }, showModal() { this.open = true; }
    }]));
    globalThis.document.getElementById = id => elements.get(id);
    const reviewed = scheduleReview(createCard('Q', 'A'), 'good');
    const state = { decks: [{ ...createDeck('First'), cards: [reviewed] }, createDeck('Second')] };
    state.activeDeckId = state.decks[0].id;
    connectDeckTransfer({ getState: () => state, stopSpeech() {}, onImport() {} });
    elements.get('open-transfer').listeners.click();
    elements.get('transfer-export-scope').value = 'all';
    elements.get('transfer-export-format').value = 'csv';
    elements.get('transfer-export-reviews').checked = false;
    elements.get('transfer-export-form').listeners.submit({ preventDefault() {} });
    let exported = readDeckFile(await blob.text(), 'csv');
    assert.equal(exported.length, 2);
    assert.equal(exported[0].cards[0].review, undefined);
    assert.equal(anchor.download, 'still-decks.csv');
    elements.get('transfer-export-scope').value = 'current';
    elements.get('transfer-export-format').value = 'json';
    elements.get('transfer-export-reviews').checked = true;
    elements.get('transfer-export-form').listeners.submit({ preventDefault() {} });
    exported = readDeckFile(await blob.text(), 'json');
    assert.equal(exported.length, 1);
    assert.deepEqual(exported[0].cards[0].review, reviewed.review);
  } finally { globalThis.document = previous.document; URL.createObjectURL = previous.create; URL.revokeObjectURL = previous.revoke; globalThis.setTimeout = previous.timeout; }
});
