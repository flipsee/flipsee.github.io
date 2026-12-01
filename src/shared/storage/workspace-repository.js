import { createDatabase } from './database.js';
import { newAccountData, validateAccountData } from '../../domain/account-data.js';
import { validatePreferences } from '../../domain/preferences.js';
import { validateReviewEvent } from '../../domain/review-event.js';
import { advanceLocalRewards, localRewardSummary } from '../../domain/session-rewards.js';
import { validateWorkspace } from './backup.js';
import { validateDecision } from '../../modules/thinking/domain.js';
import { validateRoutine } from '../../modules/timers/domain.js';

function newWorkspace(now) {
  return { version: 1, id: crypto.randomUUID(), revision: 0, createdAt: now,
    data: newAccountData(), events: [], rewards: [], shared: { favorites: [], history: [], worksheets: [], pickers: [] } };
}
const conflict = () => Object.assign(new Error('This workspace changed in another tab. Load latest data before saving.'), { status: 409 });

/** Canonical local workspace adapter; compatible with the learning controller's save contract. */
export function createWorkspaceRepository({ database = createDatabase(), now = Date.now } = {}) {
  function present(record) {
    return { user: { id: record.id, name: 'Local workspace', username: 'this-device' }, revision: record.revision,
      data: { ...record.data, preferences: validatePreferences(record.data.preferences), gamification: localRewardSummary(record.rewards, record.data, now()) } };
  }
  function transaction(change) {
    return database.transact(stored => {
      const record = stored || newWorkspace(now());
      const outcome = change(record);
      return { record: !stored || outcome.write ? record : undefined, result: structuredClone(outcome.result) };
    });
  }
  return {
    session: () => transaction(record => ({ result: present(record) })),
    decisions: () => transaction(record => ({ result: record.shared.worksheets })),
    routines: () => transaction(record => ({ result: record.shared.routines || [] })),
    async saveRoutine(routine, expectedRevision = null) {
      const draft = validateRoutine(routine);
      if (!draft.id) throw new Error('A saved routine needs an ID.');
      return transaction(record => {
        const routines = record.shared.routines ||= [];
        const index = routines.findIndex(item => item.id === draft.id);
        const previous = routines[index];
        if (previous ? previous.revision !== expectedRevision : expectedRevision !== null) throw conflict();
        if (!previous && routines.length >= 100) throw new Error('You can save up to 100 routines. Delete one before adding another.');
        const saved = { ...draft, revision: (previous?.revision ?? 0) + 1 };
        if (index < 0) routines.push(saved); else routines[index] = saved;
        record.revision++;
        return { write: true, result: saved };
      });
    },
    deleteRoutine(id, expectedRevision) {
      return transaction(record => {
        const routines = record.shared.routines || [];
        const index = routines.findIndex(item => item.id === id);
        if (index < 0 || routines[index].revision !== expectedRevision) throw conflict();
        routines.splice(index, 1); record.revision++;
        return { write: true, result: { deleted: id } };
      });
    },
    deleteDecision(id, expectedRevision) {
      return transaction(record => {
        const index = record.shared.worksheets.findIndex(item => item.id === id);
        if (index < 0 || record.shared.worksheets[index].revision !== expectedRevision) throw conflict();
        record.shared.worksheets.splice(index, 1);
        record.revision++;
        return { write: true, result: { deleted: id } };
      });
    },
    async saveDecision(decision, expectedRevision = null) {
      const draft = structuredClone(validateDecision(decision));
      return transaction(record => {
        const index = record.shared.worksheets.findIndex(item => item.id === draft.id);
        const previous = record.shared.worksheets[index];
        if (previous ? previous.revision !== expectedRevision : expectedRevision !== null) throw conflict();
        if (previous && (JSON.stringify(previous.method) !== JSON.stringify(draft.method) || previous.createdAt !== draft.createdAt)) {
          throw new Error('A saved decision must retain its original method and creation date.');
        }
        const saved = { ...draft, revision: (previous?.revision ?? 0) + 1, updatedAt: Math.max(now(), draft.createdAt) };
        if (index < 0) record.shared.worksheets.push(saved); else record.shared.worksheets[index] = saved;
        record.revision++;
        return { write: true, result: saved };
      });
    },
    async save(data, revision, reviewEvent) {
      const snapshot = structuredClone({ decks: data.decks, preferences: validatePreferences(data.preferences), study: data.study });
      validateAccountData(snapshot);
      return transaction(record => {
        if (revision !== record.revision) throw conflict();
        if (reviewEvent !== undefined) {
          const event = validateReviewEvent(record.data, snapshot, reviewEvent);
          snapshot.decks.find(deck => deck.id === event.deckId).cards.find(card => card.id === event.cardId).review = event.review;
          const { review, ...history } = event;
          record.events.push({ ...history, id: (record.events.at(-1)?.id ?? 0) + 1 });
        }
        advanceLocalRewards(record.rewards, record.data, snapshot, now());
        record.data = snapshot; record.revision++;
        return { write: true, result: present(record) };
      });
    },
    statistics({ deckId, before } = {}) {
      return transaction(record => {
        const events = record.events.filter(item => deckId === undefined || item.deckId === deckId);
        const daily = new Map();
        for (const event of events) {
          if (!daily.has(event.day)) daily.set(event.day, { day: event.day, total: 0, good: 0, okay: 0, again: 0, repeatTotal: 0, repeatGood: 0 });
          const day = daily.get(event.day);
          day.total++; day[event.rating]++;
          if (!event.isNew) { day.repeatTotal++; if (event.rating === 'good') day.repeatGood++; }
        }
        const history = events.filter(item => before === undefined || item.id < before).slice().reverse().slice(0, 51);
        const more = history.length > 50; if (more) history.pop();
        return { result: { startedAt: record.createdAt, daily: [...daily.values()].sort((a, b) => a.day.localeCompare(b.day)),
          history, nextCursor: more ? history.at(-1).id : null,
          workload: record.data.decks.filter(deck => deckId === undefined || deck.id === deckId) } };
      });
    },
    exportWorkspace: () => transaction(record => ({ result: { data: record.data, events: record.events, rewards: record.rewards,
      createdAt: record.createdAt, shared: record.shared } })),
    async restoreWorkspace(workspace, revision) {
      const validated = validateWorkspace(workspace);
      return transaction(record => {
        if (record.revision !== revision) throw conflict();
        const previousRevisions = new Map(record.shared.worksheets.map(item => [item.id, item.revision]));
        for (const decision of validated.shared.worksheets) {
          decision.revision = Math.max(decision.revision, previousRevisions.get(decision.id) ?? 0) + 1;
        }
        const previousRoutines = new Map((record.shared.routines || []).map(item => [item.id, item.revision]));
        for (const routine of validated.shared.routines || []) {
          routine.revision = Math.max(routine.revision, previousRoutines.get(routine.id) ?? 0) + 1;
        }
        // Retain a monotonically increasing local revision so stale tabs cannot overwrite a restore.
        Object.assign(record, validated, { id: crypto.randomUUID(), revision: record.revision + 1, version: 1 });
        return { write: true, result: present(record) };
      });
    },
    close: () => database.close()
  };
}
