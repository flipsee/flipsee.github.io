import { validateAccountData } from '../../domain/account-data.js';
import { validatePreferences } from '../../domain/preferences.js';
import { STUDY_MODES } from '../../domain/study-session.js';
import { validateDecision } from '../../modules/thinking/domain.js';
import { validateRoutine } from '../../modules/timers/domain.js';

export const MAX_BACKUP_BYTES = 50 * 1024 * 1024;
const validTime = value => Number.isFinite(value) && value >= 0 && value <= 8.64e15;
const day = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const text = value => typeof value === 'string' && value.length > 0;
const only = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).every(key => keys.includes(key));

/** Validate before opening a write transaction. Never accept secrets or arbitrary root fields. */
export function validateWorkspace(workspace) {
  const invalid = () => { throw new Error('This workspace backup contains invalid or unsupported data. Nothing has been replaced.'); };
  if (!only(workspace, ['data', 'events', 'rewards', 'createdAt', 'shared']) || !validTime(workspace.createdAt)) invalid();
  const { data, events, rewards, shared } = workspace;
  if (!only(data, ['decks', 'preferences', 'study']) || !Array.isArray(events) || !Array.isArray(rewards)) invalid();
  validateAccountData(data);
  const deckIds = data.decks.map(deck => deck.id);
  const cardIds = data.decks.flatMap(deck => deck.cards.map(card => card.id));
  if (new Set(deckIds).size !== deckIds.length || new Set(cardIds).size !== cardIds.length) invalid();
  if (!only(shared, ['favorites', 'history', 'worksheets', 'pickers', 'routines'])
    || !['favorites', 'history', 'worksheets', 'pickers'].every(key => Array.isArray(shared[key]))) invalid();
  shared.worksheets.forEach(validateDecision);
  if (new Set(shared.worksheets.map(item => item.id)).size !== shared.worksheets.length) invalid();
  if (shared.routines !== undefined) {
    if (!Array.isArray(shared.routines) || shared.routines.length > 100) invalid();
    shared.routines.forEach(item => { validateRoutine(item); if (item.id === undefined || item.revision === undefined) invalid(); });
    if (new Set(shared.routines.map(item => item.id)).size !== shared.routines.length) invalid();
  }
  let previous = 0;
  for (const event of events) {
    if (!only(event, ['id', 'deckId', 'deckName', 'cardId', 'question', 'type', 'rating', 'reviewedAt', 'day', 'isNew'])
      || !Number.isSafeInteger(event.id) || event.id <= previous || !text(event.deckId) || !text(event.cardId)
      || typeof event.deckName !== 'string' || typeof event.question !== 'string'
      || !['basic', 'cloze', 'image', 'typed', 'choice'].includes(event.type)
      || !['again', 'okay', 'good'].includes(event.rating) || ![0, 1].includes(event.isNew)
      || !validTime(event.reviewedAt) || !day(event.day)) invalid();
    previous = event.id;
  }
  const seeds = new Set();
  for (const reward of rewards) {
    if (!only(reward, ['seed', 'deckId', 'mode', 'cardIds', 'progress', 'misses', 'completedDay'])
      || !text(reward.seed) || seeds.has(reward.seed) || !text(reward.deckId) || !Object.hasOwn(STUDY_MODES, reward.mode)
      || !Array.isArray(reward.cardIds) || !reward.cardIds.length || !reward.cardIds.every(text)
      || new Set(reward.cardIds).size !== reward.cardIds.length
      || !Number.isSafeInteger(reward.progress) || reward.progress < 0 || reward.progress > reward.cardIds.length
      || !Number.isSafeInteger(reward.misses) || reward.misses < 0 || reward.misses > reward.progress
      || (reward.completedDay !== null && (!day(reward.completedDay) || reward.progress === 0))) invalid();
    seeds.add(reward.seed);
  }
  return { ...structuredClone(workspace), data: { ...structuredClone(data), preferences: validatePreferences(data.preferences) } };
}

export function exportBackup(workspace, now = Date.now()) {
  const content = validateWorkspace(workspace);
  const text = JSON.stringify({ format: 'shiori-workspace', version: 1, exportedAt: new Date(now).toISOString(), workspace: content }, null, 2);
  if (new TextEncoder().encode(text).length > MAX_BACKUP_BYTES) throw new Error('This workspace exceeds the 50 MB backup limit. Export decks separately to reduce it.');
  return { text, mime: 'application/json', extension: 'json' };
}

export function readBackup(text) {
  if (typeof text !== 'string' || new TextEncoder().encode(text).length > MAX_BACKUP_BYTES) throw new Error('Choose a Shiori workspace backup up to 50 MB.');
  let value;
  try { value = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { throw new Error('The backup is not valid JSON.'); }
  if (value?.format !== 'shiori-workspace' || value.version !== 1) throw new Error('Unsupported backup format or version. Use Learning to import Still deck CSV/JSON files.');
  return validateWorkspace(value.workspace);
}
