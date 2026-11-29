import { createDeck, isLibrary } from './library.js';
import { DEFAULT_PREFERENCES, validatePreferences, localDay, getDailyProgress } from './preferences.js';
import { createStudySession, studyOptions, validateStudyOptions, isPractice } from './study-session.js';
import { RATINGS, getDueCards } from './review-schedule.js';

/** Trim a display name; usernames and authentication are server responsibilities. */
export function accountName(value) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 60) {
    throw new Error('Enter a name between 1 and 60 characters.');
  }
  return value.trim();
}

/** Create an isolated account snapshot; every account must retain at least one deck. */
export function newAccountData(decks = [createDeck('My first deck')], preferences = DEFAULT_PREFERENCES) {
  return { decks: structuredClone(decks.length ? decks : [createDeck('My first deck')]), preferences: structuredClone(preferences), study: null };
}

/**
 * Validate a persisted {decks, preferences, study} snapshot on both client and server.
 * Missing optional fields remain valid for older browsers/imports. This checks
 * shape and queue consistency, not authorization or review/reward transitions.
 * Returns the same object; it does not fill defaults or mutate historical data.
 */
export function validateAccountData(data) {
  if (!data || !isLibrary(data.decks) || !data.decks.length) throw new Error('This account has an invalid library.');
  validatePreferences(data.preferences);
  const study = data.study;
  if (study !== null) {
    if (study?.timezoneOffset !== undefined && (!Number.isInteger(study.timezoneOffset) || Math.abs(study.timezoneOffset) > 840)) throw new Error('Choose a valid study timezone.');
    const deck = data.decks.find(item => item.id === study?.activeDeckId);
    const availableCards = new Set(deck?.cards.map(card => card.id));
    const session = study?.session;
    if (session) validateStudyOptions(studyOptions(session));
    if (!deck || !['study', 'cards'].includes(study.view) || typeof study.day !== 'string'
      || !session || !Array.isArray(session.cardIds) || new Set(session.cardIds).size !== session.cardIds.length
      || (study.resting !== undefined && typeof study.resting !== 'boolean')
      || (study.resting === true && session.index !== session.cardIds.length)
      || (session.mode === 'short' && session.cardIds.length > (session.cardLimit ?? 3))
      || (session.choiceSeed !== undefined && (typeof session.choiceSeed !== 'string' || !session.choiceSeed.length || session.choiceSeed.length > 128))
      || !session.cardIds.every(id => availableCards.has(id))
      || !Number.isSafeInteger(session.index) || session.index < 0 || session.index > session.cardIds.length
      || typeof session.revealed !== 'boolean' || !Array.isArray(session.ratings)
      || session.ratings.length !== session.index
      || !session.ratings.every((item, index) => item?.cardId === session.cardIds[index] && RATINGS.includes(item.rating))) {
      throw new Error('This account has invalid study progress.');
    }
  }
  return data;
}

/**
 * Restore saved practice/resting sessions; otherwise rebuild the due queue as needed.
 * Completed non-empty sessions remain a stopping point for the current local day.
 * now is epoch milliseconds, injectable for midnight and scheduling tests.
 */
export function restoreAccountStudy(data, now = Date.now()) {
  const activeDeckId = data.study?.activeDeckId || data.decks[0].id;
  const deck = data.decks.find(item => item.id === activeDeckId);
  const saved = data.study;
  const practice = saved && isPractice(saved.session);
  const finished = saved && saved.session.index >= saved.session.cardIds.length;
  const resume = saved && (saved.resting || ((practice || saved.day === localDay(now))
    && !(!practice && finished && !saved.session.cardIds.length && getDueCards(deck.cards, now).length && !getDailyProgress(data.decks, data.preferences.dailyLimit, now).reached)));
  const session = resume ? structuredClone(saved.session) : createStudySession(data.decks, activeDeckId, data.preferences, now);
  if (!isPractice(session) && getDailyProgress(data.decks, data.preferences.dailyLimit, now).reached) session.cardIds = session.cardIds.slice(0, session.index);
  return {
    activeDeckId, view: saved?.view || 'study',
    session, resting: saved?.resting === true
  };
}

/**
 * Project live UI state onto the persistence contract without copying large libraries.
 * Typed drafts, speech state, filters and server-derived rewards must never be sent.
 * The returned deck/session references are read-only until the save is confirmed.
 * timezoneOffset uses Date#getTimezoneOffset: minutes west of UTC (Singapore=-480).
 */
export function accountSnapshot(state, day = localDay(), timezoneOffset = new Date().getTimezoneOffset()) {
  return { decks: state.decks, preferences: state.preferences, study: {
    activeDeckId: state.activeDeckId, view: state.view, session: state.session,
    resting: state.resting === true, day, timezoneOffset
  } };
}
