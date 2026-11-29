import { RATINGS, getDueCards } from './review-schedule.js';
import { getDailyProgress } from './preferences.js';
import { validTags } from './tags.js';
import { isDifficult } from './difficult-cards.js';

export const STUDY_MODES = { due: 'Scheduled reviews', short: 'Short practice', cram: 'Cram all cards', missed: 'Practice missed cards', tags: 'Study selected tags', difficult: 'Practice difficult cards' };

/** Read mode options with legacy defaults without altering a saved session. */
export function studyOptions(session = {}) {
  const options = { mode: session.mode === undefined ? 'due' : session.mode, tags: session.tags === undefined ? [] : session.tags };
  if (options.mode === 'short' || session.cardLimit !== undefined) options.cardLimit = session.cardLimit === undefined ? 3 : session.cardLimit;
  return options;
}
/** Practice modes do not change due dates, daily card limits or review statistics. */
export function isPractice(session) { return studyOptions(session).mode !== 'due'; }

/** Validate mode/tag/short-size combinations before creating or restoring a queue. */
export function validateStudyOptions(options) {
  if (!options || !Object.hasOwn(STUDY_MODES, options.mode) || !validTags(options.tags)
    || (options.mode === 'tags' ? !options.tags.length : options.tags.length > 0)) throw new Error('Choose a study mode and select up to 10 tags for tag practice.');
  if (options.cardLimit !== undefined && (options.mode !== 'short' || ![3, 4, 5].includes(options.cardLimit))) throw new Error('Choose 3, 4 or 5 cards for a short practice session.');
  return options;
}

/** Filter candidates only; ordering and daily/short-session limits are applied later. */
export function eligibleStudyCards(cards, options = { mode: 'due', tags: [] }, now = Date.now()) {
  validateStudyOptions(options);
  if (options.mode === 'due') return getDueCards(cards, now);
  if (options.mode === 'missed') return cards.filter(card => card.review?.lastRating === 'again');
  if (options.mode === 'difficult') return cards.filter(isDifficult);
  if (options.mode === 'tags') return cards.filter(card => (card.tags || []).some(tag => options.tags.includes(tag)));
  return [...cards];
}

/**
 * Snapshot an eligible queue with a fresh choiceSeed (also the reward ledger identity).
 * now/random are injectable; only due mode obeys the scheduled-review daily limit.
 * Short practice may contain fewer than the requested 3–5 cards in a small deck.
 */
export function createStudySession(decks, deckId, preferences, now = Date.now(), random = Math.random, options = { mode: 'due', tags: [] }) {
  const deck = decks.find(item => item.id === deckId);
  const session = createSession(eligibleStudyCards(deck.cards, options, now), preferences.randomizeOrder, random);
  const { remaining } = getDailyProgress(decks, preferences.dailyLimit, now);
  const limit = options.mode === 'short' ? (options.cardLimit ?? 3) : options.mode === 'due' ? remaining : Infinity;
  return { ...session, cardIds: session.cardIds.slice(0, limit),
    choiceSeed: crypto.randomUUID(), mode: options.mode, tags: [...options.tags],
    ...(options.mode === 'short' ? { cardLimit: limit } : {}) };
}

/** Create queue-only state and optionally shuffle its copy; never mutate library order. */
export function createSession(cards, shuffled = false, random = Math.random) {
  const cardIds = cards.map(card => card.id);
  if (shuffled) {
    for (let i = cardIds.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [cardIds[i], cardIds[j]] = [cardIds[j], cardIds[i]];
    }
  }
  return { cardIds, index: 0, revealed: false, ratings: [] };
}

/** Return a revealed queue state; persisting it is the caller's responsibility. */
export function revealAnswer(session) {
  return { ...session, revealed: true };
}

/** Advance once after reveal; completed/unrevealed sessions are unchanged (same object). */
export function rateCard(session, rating) {
  if (!RATINGS.includes(rating)) throw new Error('Unknown rating.');
  if (!session.revealed || session.index >= session.cardIds.length) return session;
  return { ...session, index: session.index + 1, revealed: false, ratings: [...session.ratings, { cardId: session.cardIds[session.index], rating }] };
}

/** Derive session-only rating counts; these are not account-wide retention statistics. */
export function getSessionStats(session) {
  return {
    total: session.cardIds.length,
    completed: session.index,
    good: session.ratings.filter(item => item.rating === 'good').length,
    okay: session.ratings.filter(item => item.rating === 'okay').length,
    again: session.ratings.filter(item => item.rating === 'again').length,
    finished: session.index >= session.cardIds.length
  };
}
