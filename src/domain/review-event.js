import { scheduleReview, RATINGS } from './review-schedule.js';
import { DIFFICULT_WINDOW } from './difficult-cards.js';

const invalid = () => Object.assign(new Error('This review could not be recorded. Reload and try again.'), { status: 400 });

/**
 * Check a due-mode rating against the previous queue and recompute its canonical
 * schedule. Optional difficulty fields are canonical, not a strict client DTO
 * equality check: older clients may legitimately omit newly introduced metadata.
 * Does not write; the workspace/account store commits the returned event with the snapshot.
 */
export function validateReviewEvent(before, after, event) {
  if (!event || typeof event !== 'object' || !RATINGS.includes(event.rating)
    || !Number.isFinite(event.reviewedAt) || event.reviewedAt < 0 || event.reviewedAt > 8.64e15 - 86400000
    || !Number.isInteger(event.timezoneOffset) || Math.abs(event.timezoneOffset) > 840) throw invalid();
  const previousDeck = before.decks.find(deck => deck.id === event.deckId);
  const deck = after.decks.find(deck => deck.id === event.deckId);
  const previous = previousDeck?.cards.find(card => card.id === event.cardId);
  const card = deck?.cards.find(card => card.id === event.cardId);
  const oldStudy = before.study; const study = after.study;
  if (!previous || !card || !oldStudy?.session.revealed || oldStudy.activeDeckId !== event.deckId
    || (oldStudy.session.mode !== undefined && oldStudy.session.mode !== 'due')
    || oldStudy.session.cardIds[oldStudy.session.index] !== event.cardId
    || study?.activeDeckId !== event.deckId || study.session.index !== oldStudy.session.index + 1
    || study.session.ratings.at(-1)?.cardId !== event.cardId || study.session.ratings.at(-1)?.rating !== event.rating) throw invalid();
  const review = scheduleReview(previous, event.rating, event.reviewedAt, after.preferences.review).review;
  // Validate the scheduling contract, not optional fields added by newer browser versions.
  // Difficulty history is rebuilt from stored evidence instead of trusting client metadata.
  if (['dueAt', 'lastReviewedAt', 'intervalMinutes', 'reviews', 'lastRating'].some(key => card.review?.[key] !== review[key])) throw invalid();
  const day = new Date(event.reviewedAt - event.timezoneOffset * 60000).toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw invalid();
  return {
    deckId: deck.id, deckName: deck.name.slice(0, 80), cardId: card.id,
    question: card.question.slice(0, 2000), type: card.type || 'basic', rating: event.rating,
    reviewedAt: event.reviewedAt, day,
    isNew: previous.review ? 0 : 1, review
  };
}

