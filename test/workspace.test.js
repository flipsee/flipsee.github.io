import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorkspaceRepository } from '../src/shared/storage/workspace-repository.js';
import { createDatabase } from '../src/shared/storage/database.js';
import { exportBackup, readBackup } from '../src/shared/storage/backup.js';
import { accountSnapshot, restoreAccountStudy } from '../src/domain/account-data.js';
import { createCard } from '../src/domain/library.js';
import { createStudySession, revealAnswer, rateCard } from '../src/domain/study-session.js';
import { scheduleReview } from '../src/domain/review-schedule.js';

// Transactional port for rule tests. Real IndexedDB abort/reload is covered by browser-check.mjs.
function memoryDatabase() {
  let record; let queue = Promise.resolve(); let fail = false;
  return {
    fail() { fail = true; },
    transact(change) {
      const result = queue.then(() => {
        const outcome = change(structuredClone(record));
        if (outcome.record) {
          if (fail) { fail = false; throw new Error('Disk full'); }
          record = structuredClone(outcome.record);
        }
        return structuredClone(outcome.result);
      });
      queue = result.catch(() => {}); return result;
    }, close() {}
  };
}
const now = new Date(2026, 10, 16, 12).getTime();

test('unavailable browser storage reports an error instead of claiming an in-memory save', async () => {
  const repository = createWorkspaceRepository({ database: createDatabase({ indexedDB: null }) });
  await assert.rejects(repository.session(), /Browser storage is unavailable.*not been saved/);
});

async function fixture(mode = 'due') {
  const database = memoryDatabase();
  const repository = createWorkspaceRepository({ database, now: () => now });
  const initial = await repository.session();
  const state = { ...initial.data, ...restoreAccountStudy(initial.data, now) };
  state.decks[0].cards = [createCard('Question?', 'Answer', 'card')];
  state.session = createStudySession(state.decks, state.activeDeckId, state.preferences, now, Math.random, { mode, tags: [] });
  let saved = await repository.save(accountSnapshot(state), initial.revision);
  state.session = revealAnswer(state.session);
  saved = await repository.save(accountSnapshot(state), saved.revision);
  return { database, repository, state, saved };
}
function rate(state, rating = 'good', practice = false) {
  const next = structuredClone(state);
  next.session = rateCard(next.session, rating);
  const event = { deckId: state.activeDeckId, cardId: 'card', rating, reviewedAt: now, timezoneOffset: new Date(now).getTimezoneOffset() };
  if (!practice) next.decks[0].cards[0] = scheduleReview(next.decks[0].cards[0], rating, now, next.preferences.review);
  return { next, event };
}

test('local schedules, history, progress and rewards commit together and persist through a new adapter', async () => {
  const { repository, database, state, saved } = await fixture();
  const { next, event } = rate(state);
  database.fail();
  await assert.rejects(repository.save(accountSnapshot(next), saved.revision, event), /Disk full/);
  assert.equal((await repository.statistics()).history.length, 0);
  assert.equal((await repository.session()).data.study.session.index, 0);
  const result = await repository.save(accountSnapshot(next), saved.revision, event);
  assert.equal(result.data.gamification.points, 10);
  const reloaded = createWorkspaceRepository({ database, now: () => now });
  assert.equal((await reloaded.session()).data.study.session.index, 1);
  const statistics = await reloaded.statistics();
  assert.equal(statistics.history.length, 1);
  assert.equal(statistics.history[0].isNew, 1);
  assert.equal(statistics.daily[0].repeatTotal, 0);
  await assert.rejects(repository.save(accountSnapshot(next), saved.revision, event), { status: 409 });
  assert.equal((await repository.statistics()).history.length, 1);
});

test('practice earns a completion once while preserving schedules and scheduled statistics', async () => {
  const { repository, state, saved } = await fixture('short');
  const { next } = rate(state, 'again', true);
  const result = await repository.save(accountSnapshot(next), saved.revision);
  assert.deepEqual(result.data.decks, state.decks);
  assert.equal((await repository.statistics()).history.length, 0);
  assert.equal(result.data.gamification.todayShortSessions, 1);
  assert.equal(result.data.gamification.points, 10);
  const repeat = await repository.save(accountSnapshot(next), result.revision);
  assert.equal(repeat.data.gamification.points, 10);
  assert.equal(repeat.data.gamification.badges.find(badge => badge.id === 'effort').earned, true);
});

test('concurrent tabs reject stale writes without losing the first tab edit', async () => {
  const database = memoryDatabase();
  const first = createWorkspaceRepository({ database }); const second = createWorkspaceRepository({ database });
  const [left, right] = await Promise.all([first.session(), second.session()]);
  left.data.decks[0].name = 'First edit'; right.data.decks[0].name = 'Stale edit';
  const outcomes = await Promise.allSettled([first.save(left.data, left.revision), second.save(right.data, right.revision)]);
  assert.equal(outcomes[0].status, 'fulfilled'); assert.equal(outcomes[1].reason.status, 409);
  assert.equal((await second.session()).data.decks[0].name, 'First edit');
});

test('full backups restore history, rewards, images, preferences and session atomically; invalid backups preserve data', async () => {
  const { repository, database, state, saved } = await fixture();
  const { next, event } = rate(state);
  const completed = await repository.save(accountSnapshot(next), saved.revision, event);
  const rich = completed.data;
  rich.decks[0].cards.push(createCard('What is shown?', 'A pixel', 'image-card', { type: 'image', imageData: 'data:image/png;base64,AAAA', imageAlt: 'A pixel', imageSide: 'question' }));
  rich.preferences.appearance = 'dark';
  await repository.save(rich, completed.revision);
  const workspace = await repository.exportWorkspace();
  const backup = exportBackup(workspace, now);
  assert.deepEqual(readBackup(backup.text), workspace);
  assert.throws(() => readBackup('{'), /valid JSON/);
  assert.throws(() => readBackup(JSON.stringify({ format: 'shiori-workspace', version: 99 })), /Unsupported/);
  const invalid = structuredClone(workspace); invalid.events[0].rating = 'forged';
  const current = await repository.session();
  await assert.rejects(repository.restoreWorkspace(invalid, current.revision), /invalid/);
  database.fail();
  await assert.rejects(repository.restoreWorkspace(workspace, current.revision), /Disk full/);
  assert.equal((await repository.session()).revision, current.revision);
  const result = await repository.restoreWorkspace(readBackup(backup.text), current.revision);
  assert.equal(result.revision, current.revision + 1);
  assert.equal(result.data.gamification.points, 10);
  assert.equal(result.data.preferences.appearance, 'dark');
  assert.equal(result.data.decks[0].cards[1].imageData, 'data:image/png;base64,AAAA');
  assert.equal((await repository.statistics()).history.length, 1);
  await assert.rejects(repository.save(current.data, current.revision), { status: 409 });
  const privateFields = structuredClone(workspace); privateFields.credentials = { token: 'secret' };
  assert.throws(() => exportBackup(privateFields), /invalid/);
});

test('deleting a deck retains local historical names and earned rewards', async () => {
  const { repository, state, saved } = await fixture(); const { next, event } = rate(state);
  const completed = await repository.save(accountSnapshot(next), saved.revision, event);
  const data = structuredClone(completed.data); data.decks = [{ id: 'replacement', name: 'Replacement', description: '', cards: [] }]; data.study = null;
  await repository.save(data, completed.revision);
  const statistics = await repository.statistics();
  assert.equal(statistics.history[0].deckName, state.decks[0].name);
  assert.equal((await repository.session()).data.gamification.points, 10);
});
