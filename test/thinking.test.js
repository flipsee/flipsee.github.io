import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDecision, validateDecision, validateMethod, loadMethods, exportDecision, readDecision, frameworkKind, worksheetCopy } from '../src/modules/thinking/domain.js';
import { frameworkGroups, renderFrameworkGroups, renderSavedEntries } from '../src/modules/thinking/presentation.js';
import { createWorkspaceRepository } from '../src/shared/storage/workspace-repository.js';
import { exportBackup, readBackup } from '../src/shared/storage/backup.js';

const method = JSON.parse(readFileSync(new URL('../data/frameworks.json', import.meta.url))).methods[0];
const catalog = JSON.parse(readFileSync(new URL('../data/frameworks.json', import.meta.url)));
const reflection = catalog.methods.find(item => item.id === 'authenticity-growth');
const concepts = catalog.methods.find(item => item.id === 'japanese-concepts-reflection');

test('frameworks group decisions and reflections while older methods retain decision wording', () => {
  const groups = frameworkGroups([method, reflection]);
  assert.deepEqual(groups.map(group => group.title), ['Decision-making', 'Self-reflection']);
  assert.equal(frameworkKind(method), 'decision');
  assert.equal(worksheetCopy(method).summaryLabel, 'Your decision');
  assert.equal(worksheetCopy(reflection).summaryLabel, 'Your insight');
  assert.equal(worksheetCopy(reflection).nextLabel, 'One small experiment');
  const invalid = { ...reflection, kind: 'unsupported' };
  assert.throws(() => validateMethod(invalid), /invalid/);
  const cards = renderFrameworkGroups([method, reflection]);
  assert.match(cards, /Self-reflection/); assert.match(cards, /Authenticity &amp; Growth/);
});

test('reflection snapshots, JSON and Markdown preserve lenses, insight, experiment and source attribution', () => {
  assert.equal(reflection.steps.length, 3);
  const entry = createDecision(reflection);
  entry.title = 'Growing into leadership'; entry.answers.identity = 'My role can evolve.';
  entry.decision = 'I can experiment without abandoning my values.'; entry.nextAction = 'Ask a colleague for feedback.';
  const imported = readDecision(exportDecision(entry, 'json').text);
  assert.equal(frameworkKind(imported.method), 'reflection');
  assert.deepEqual(imported.answers, entry.answers); assert.equal(imported.nextAction, entry.nextAction);
  assert.match(imported.method.sourceNote, /Herminia Ibarra/);
  const markdown = exportDecision(entry, 'markdown').text;
  assert.match(markdown, /^# Reflection worksheet/); assert.match(markdown, /## Your insight/);
  assert.match(markdown, /## One small experiment/); assert.match(markdown, /Herminia Ibarra/);
  assert.doesNotMatch(markdown, /## Decision/);
  const list = renderSavedEntries([entry]);
  assert.match(list, />Reflection<\/span>/);
});

test('Japanese concepts are available as an optional self-reflection framework and survive worksheet export', () => {
  validateMethod(concepts);
  assert.equal(concepts.kind, 'reflection');
  assert.equal(concepts.steps.length, 12);
  assert.match(concepts.description, /Choose one/);
  assert.match(concepts.sourceNote, /not a single traditional canon/);
  const cards = renderFrameworkGroups([concepts]);
  assert.match(cards, /Self-reflection/);
  assert.match(cards, /Japanese Concepts for Reflection/);
  const entry = createDecision(concepts);
  entry.answers['ichigo-ichie'] = 'I want to be present in this conversation.';
  const imported = readDecision(exportDecision(entry, 'json').text);
  assert.deepEqual(imported.method, concepts);
  assert.equal(imported.answers['ichigo-ichie'], entry.answers['ichigo-ichie']);
  assert.equal(imported.answers.ikigai, '');
});

test('reflection saves and full backups preserve type and content alongside existing decisions', async () => {
  const { repository } = setup();
  await repository.saveDecision(createDecision(method));
  const entry = createDecision(reflection); entry.decision = 'Growth can stretch familiar habits.';
  await repository.saveDecision(entry);
  const saved = readBackup(exportBackup(await repository.exportWorkspace()).text);
  assert.equal(saved.shared.worksheets.length, 2);
  assert.equal(frameworkKind(saved.shared.worksheets[1].method), 'reflection');
  assert.equal(saved.shared.worksheets[1].decision, entry.decision);
  const unsafe = { ...entry, title: '<img src=x onerror=alert(1)>' };
  assert.doesNotMatch(renderSavedEntries([unsafe]), /<img/);
});
function setup() {
  let saved; let fail = false;
  const database = { async transact(change) {
    const outcome = change(structuredClone(saved));
    if (outcome.record) {
      if (fail) { fail = false; throw new Error('Storage full'); }
      saved = structuredClone(outcome.record);
    }
    return structuredClone(outcome.result);
  }, close() {} };
  return { repository: createWorkspaceRepository({ database }), database, fail: () => { fail = true; } };
}

test('deleting a reflection or decision removes only that entry and stale saves cannot recreate it', async () => {
  const { repository } = setup();
  const learning = await repository.session();
  const entries = [await repository.saveDecision(createDecision(method)), await repository.saveDecision(createDecision(reflection))];
  for (const entry of entries) {
    const markup = renderSavedEntries([entry]);
    assert.match(markup, /data-action="delete"/);
    assert.ok(markup.includes(`aria-label="Delete ${frameworkKind(entry.method)}:`));
    await repository.deleteDecision(entry.id, entry.revision);
    assert.equal((await repository.decisions()).some(item => item.id === entry.id), false);
    await assert.rejects(repository.saveDecision(entry, entry.revision), { status: 409 });
  }
  assert.deepEqual((await repository.session()).data, learning.data);
  assert.deepEqual((await repository.exportWorkspace()).shared.worksheets, []);
});

test('failed or stale deletion preserves the saved worksheet and other entries', async () => {
  const { repository, fail } = setup();
  const entry = await repository.saveDecision(createDecision(reflection));
  const other = await repository.saveDecision(createDecision(method));
  fail();
  await assert.rejects(repository.deleteDecision(entry.id, entry.revision), /Storage full/);
  assert.equal((await repository.decisions()).length, 2);
  const updated = await repository.saveDecision({ ...entry, title: 'Updated elsewhere' }, entry.revision);
  await assert.rejects(repository.deleteDecision(entry.id, entry.revision), { status: 409 });
  assert.equal((await repository.decisions()).find(item => item.id === entry.id).title, 'Updated elsewhere');
  await repository.deleteDecision(entry.id, updated.revision);
  assert.deepEqual((await repository.decisions()).map(item => item.id), [other.id]);
});

test('catalog supports additional methods and validates step identities before rendering', async () => {
  assert.equal(method.steps.length, 8);
  const second = { ...structuredClone(method), id: 'another-method', name: 'Another approach' };
  const methods = await loadMethods(async () => ({ ok: true, json: async () => ({ version: 1, methods: [method, second] }) }));
  assert.equal(methods.length, 2);
  const duplicate = structuredClone(method); duplicate.steps[1].id = duplicate.steps[0].id;
  assert.throws(() => validateMethod(duplicate), /invalid/);
  await assert.rejects(loadMethods(async () => ({ ok: false })), /could not load/);
});

test('new decisions retain method/version snapshots and allow optional answers and an empty decision', () => {
  const source = structuredClone(method); const decision = createDecision(source);
  source.steps[0].title = 'A revised method'; source.version++;
  assert.equal(decision.method.version, 1);
  assert.equal(decision.method.steps[0].title, 'Don’t rush.');
  assert.equal(decision.status, 'draft'); assert.equal(decision.completedAt, null);
  assert.equal(Object.keys(decision.answers).length, 8);
  validateDecision(decision);
  decision.step = 8; decision.status = 'completed'; decision.completedAt = Date.now();
  validateDecision(decision);
  decision.answers.extra = 'Invalid step'; assert.throws(() => validateDecision(decision), /invalid/);
});

test('decision saves preserve learning and use per-decision revisions while learning changes independently', async () => {
  const { repository } = setup(); const initial = await repository.session();
  const first = await repository.saveDecision(createDecision(method));
  assert.deepEqual((await repository.session()).data, initial.data);
  const learning = await repository.session(); learning.data.decks[0].name = 'Preserved learning';
  await repository.save(learning.data, learning.revision);
  first.title = 'A considered decision'; first.answers.facts = 'The facts I know';
  const saved = await repository.saveDecision(first, first.revision);
  assert.equal((await repository.session()).data.decks[0].name, 'Preserved learning');
  assert.equal(saved.revision, first.revision + 1);
  await assert.rejects(repository.saveDecision(first, first.revision), { status: 409 });
  assert.equal((await repository.decisions())[0].title, 'A considered decision');
});

test('failed autosaves do not overwrite a saved decision; retry succeeds and method identity is immutable', async () => {
  const { repository, fail } = setup();
  const first = await repository.saveDecision(createDecision(method));
  const draft = structuredClone(first); draft.answers.pause = 'Time to reflect';
  fail(); await assert.rejects(repository.saveDecision(draft, first.revision), /Storage full/);
  assert.equal((await repository.decisions())[0].answers.pause, '');
  const result = await repository.saveDecision(draft, first.revision);
  assert.equal(result.answers.pause, 'Time to reflect');
  result.method.version++;
  await assert.rejects(repository.saveDecision(result, result.revision), /original method/);
});

test('decision JSON and Markdown exports preserve notes; importing creates a separate identity', () => {
  const decision = createDecision(method); decision.title = 'Role change'; decision.answers.facts = 'First fact\nSecond fact';
  decision.decision = 'Take more time'; decision.nextAction = 'Talk to the team';
  const imported = readDecision(exportDecision(decision, 'json').text);
  assert.notEqual(imported.id, decision.id); assert.deepEqual(imported.answers, decision.answers);
  assert.deepEqual(imported.method, decision.method);
  const markdown = exportDecision(decision, 'markdown').text;
  assert.match(markdown, /First fact\n> Second fact/); assert.match(markdown, /Talk to the team/);
  assert.throws(() => readDecision('{'), /valid JSON/);
  assert.throws(() => readDecision('{"format":"shiori-decision","version":99}'), /supported/);
});

test('complete workspace backups preserve decisions and reject duplicate or malformed worksheets', async () => {
  const { repository } = setup(); const stale = await repository.saveDecision(createDecision(method));
  const workspace = await repository.exportWorkspace();
  const restored = readBackup(exportBackup(workspace).text);
  assert.deepEqual(restored.shared.worksheets, workspace.shared.worksheets);
  const current = await repository.session();
  await repository.restoreWorkspace(restored, current.revision);
  assert.equal((await repository.decisions()).length, 1);
  await assert.rejects(repository.saveDecision(stale, stale.revision), { status: 409 });
  restored.shared.worksheets.push(structuredClone(restored.shared.worksheets[0]));
  assert.throws(() => exportBackup(restored), /invalid/);
});
