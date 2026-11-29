import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newComparison, newComparisonOption, validateComparison, removeComparisonOption, COMPARISON_FIELDS } from '../src/modules/thinking/comparison-domain.js';
import { createDecision, validateDecision, exportDecision, readDecision } from '../src/modules/thinking/domain.js';
import { renderComparisonBoard } from '../src/modules/thinking/comparison.js';
import { createWorkspaceRepository } from '../src/shared/storage/workspace-repository.js';
import { exportBackup, readBackup } from '../src/shared/storage/backup.js';

const catalog = JSON.parse(readFileSync(new URL('../data/frameworks.json', import.meta.url)));
const method = catalog.methods.find(method => method.layout === 'comparison');

test('comparison defaults, bounds, IDs and preferred references validate without affecting legacy worksheets', () => {
  const entry = createDecision(method);
  assert.equal(entry.comparison.options.length, 2); validateDecision(entry);
  const legacy = createDecision(catalog.methods[0]); assert.equal(legacy.comparison, undefined); validateDecision(legacy);
  assert.equal(validateComparison(newComparison()).version, 1);
  const invalid = change => { const board = newComparison(); change(board); assert.throws(() => validateComparison(board), /invalid/); };
  invalid(board => { board.options.pop(); });
  invalid(board => { board.options.push(...Array.from({ length: 5 }, newComparisonOption)); });
  invalid(board => { board.options[1].id = board.options[0].id; });
  invalid(board => { board.preferredId = 'missing'; });
  invalid(board => { board.options[0].name = 'x'.repeat(121); });
  invalid(board => { board.options[0].benefits = 'x'.repeat(2001); });
  invalid(board => { board.options[0].extra = 'unsupported'; });
  invalid(board => { delete board.options[0].people; });
  invalid(board => { board.version = 99; });
});

test('removal clears only a removed preference and preserves remaining IDs/notes', () => {
  const board = newComparison(); board.options.push(newComparisonOption());
  board.options[0].benefits = 'Keep these notes'; board.preferredId = board.options[2].id;
  const after = removeComparisonOption(board, board.options[2].id);
  assert.equal(after.preferredId, null); assert.equal(after.options[0].benefits, 'Keep these notes');
  assert.equal(after.options[0].id, board.options[0].id);
  assert.throws(() => removeComparisonOption(after, after.options[0].id), /at least two/);
});

test('comparison JSON, Markdown and safe rendering preserve all criteria, context and conclusion', () => {
  const entry = createDecision(method); entry.answers.context = 'What matters'; entry.decision = 'My choice'; entry.nextAction = 'Ask the team';
  entry.comparison.options[0].name = '<img src=x onerror=alert(1)>';
  for (const field of COMPARISON_FIELDS) entry.comparison.options[0][field.id] = `${field.label}\nMore notes`;
  entry.comparison.preferredId = entry.comparison.options[0].id;
  const restored = readDecision(exportDecision(entry, 'json').text);
  assert.deepEqual(restored.comparison, entry.comparison); assert.notEqual(restored.id, entry.id);
  const markdown = exportDecision(entry, 'markdown').text;
  for (const text of ['# Comparison worksheet', '#### Benefits', '#### Drawbacks', '#### Uncertainties', '#### People affected', 'Preferred: Yes', 'My choice', 'Ask the team', 'What matters']) assert.ok(markdown.includes(text), text);
  const markup = renderComparisonBoard(entry);
  assert.match(markup, /&lt;img/); assert.doesNotMatch(markup, /<img/);
  assert.match(markup, /scroll horizontally/); assert.match(markup, /data-preferred="true"/);
});

test('repository revisions and atomic backups preserve comparison boards and reject malformed restores', async () => {
  let record; let fail = false;
  const repo = createWorkspaceRepository({ database: { async transact(change) {
    const outcome = change(structuredClone(record));
    if (fail && outcome.record) { fail = false; throw new Error('Disk full'); }
    if (outcome.record) record = structuredClone(outcome.record);
    return structuredClone(outcome.result);
  }, close() {} } });
  let saved = await repo.saveDecision(createDecision(method));
  saved.comparison.options[0].benefits = 'A persisted benefit';
  saved = await repo.saveDecision(saved, saved.revision);
  const stale = structuredClone(saved);
  fail = true; const changed = structuredClone(saved); changed.comparison.options[0].benefits = 'Must not overwrite';
  await assert.rejects(repo.saveDecision(changed, changed.revision), /Disk full/);
  assert.equal((await repo.decisions())[0].comparison.options[0].benefits, 'A persisted benefit');
  const backup = readBackup(exportBackup(await repo.exportWorkspace()).text);
  const session = await repo.session(); await repo.restoreWorkspace(backup, session.revision);
  await assert.rejects(repo.saveDecision(stale, stale.revision), { status: 409 });
  assert.deepEqual((await repo.decisions())[0].comparison, saved.comparison);
  const malformed = structuredClone(backup); malformed.shared.worksheets[0].comparison.preferredId = 'absent';
  await assert.rejects(repo.restoreWorkspace(malformed, (await repo.session()).revision), /invalid/);
  assert.deepEqual((await repo.decisions())[0].comparison, saved.comparison);
});
