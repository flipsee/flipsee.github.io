import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createAccountStore } from '../server/account-store.js';
import { createGamificationStore } from '../server/gamification.js';
import { accountSnapshot, newAccountData, validateAccountData } from '../src/domain/account-data.js';
import { createStudySession, rateCard, revealAnswer } from '../src/domain/study-session.js';
import { escapeHtml } from '../src/ui/html.js';
import { escapeHtml as legacyEscapeHtml } from '../src/ui/render.js';

function stateForPractice() {
  const data = newAccountData();
  data.decks[0].cards = ['a', 'b', 'c'].map(id => ({ id, question: `${id}?`, answer: id }));
  return { ...data, activeDeckId: data.decks[0].id, view: 'study',
    session: createStudySession(data.decks, data.decks[0].id, data.preferences, Date.now(), Math.random, { mode: 'short', tags: [], cardLimit: 3 }) };
}

test('snapshot projection excludes transient UI/server fields without copying the library', () => {
  const state = { ...stateForPractice(), typedAttempt: { value: 'draft' }, choiceAttempt: { indices: [0] },
    gamification: { points: 100 }, encouragement: 'Nice work', difficultOnly: true };
  const snapshot = accountSnapshot(state, '2026-10-20', -480);
  assert.deepEqual(Object.keys(snapshot), ['decks', 'preferences', 'study']);
  assert.equal(snapshot.decks, state.decks);
  assert.equal(snapshot.study.session, state.session);
  assert.equal(snapshot.study.timezoneOffset, -480);
  assert.equal(snapshot.study.resting, false);
  assert.equal(snapshot.gamification, undefined);
  validateAccountData(snapshot);
  assert.equal(state.typedAttempt.value, 'draft');
});

test('HTML utility retains its compatibility export and escapes text/attributes', () => {
  assert.equal(escapeHtml, legacyEscapeHtml);
  assert.equal(escapeHtml('<img title="a&b">\''), '&lt;img title=&quot;a&amp;b&quot;&gt;&#39;');
  assert.equal(escapeHtml(42), '42');
});

test('reward flips and unchanged-queue ratings do not scan unrelated library cards', () => {
  const db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE users(id TEXT PRIMARY KEY); INSERT INTO users VALUES ('one');");
  try {
    const rewards = createGamificationStore(db);
    const initial = accountSnapshot(stateForPractice());
    rewards.advance('one', {}, initial);
    const revealed = structuredClone(initial);
    revealed.study.session = revealAnswer(revealed.study.session);
    const rated = structuredClone(revealed);
    rated.study.session = rateCard(rated.study.session, 'good');
    // Deliberately fail if a non-limit transition touches the account-wide library.
    Object.defineProperty(revealed, 'decks', { get() { throw new Error('Unnecessary library scan'); } });
    Object.defineProperty(rated, 'decks', { get() { throw new Error('Unnecessary library scan'); } });
    rewards.advance('one', initial, revealed);
    rewards.advance('one', revealed, rated);
    assert.equal(rewards.load('one', rated).points, 0);
  } finally { db.close(); }
});

test('a reward-summary failure rolls back the snapshot and reward ledger before commit', async () => {
  const originalPrepare = DatabaseSync.prototype.prepare;
  let failSummary = false;
  let store;
  // Fault injection at the query boundary, with no production-only test hooks.
  try {
    DatabaseSync.prototype.prepare = function(sql) {
      const statement = originalPrepare.call(this, sql);
      if (!sql.includes('COUNT(DISTINCT completed_day)')) return statement;
      return { get(...args) {
        if (failSummary) throw new Error('Simulated summary failure');
        return statement.get(...args);
      } };
    };
    store = createAccountStore();
  } finally { DatabaseSync.prototype.prepare = originalPrepare; }
  try {
    const userId = store.session(await store.register('atomic_summary', 'a sufficiently long password')).user.id;
    let saved = store.save(userId, accountSnapshot(stateForPractice()), 0);
    for (let index = 0; index < 3; index++) {
      let next = structuredClone(saved.data);
      next.study.session = revealAnswer(next.study.session);
      saved = store.save(userId, next, saved.revision);
      next = structuredClone(saved.data);
      next.study.session = rateCard(next.study.session, 'good');
      if (index === 2) {
        const before = store.load(userId);
        failSummary = true;
        assert.throws(() => store.save(userId, structuredClone(next), saved.revision), /Simulated summary failure/);
        failSummary = false;
        assert.deepEqual(store.load(userId), before);
      }
      saved = store.save(userId, next, saved.revision);
    }
    assert.equal(saved.data.gamification.points, 10, 'Retry after rollback awards exactly once.');
    assert.equal(saved.data.study.session.index, 3);
  } finally { store.close(); }
});
