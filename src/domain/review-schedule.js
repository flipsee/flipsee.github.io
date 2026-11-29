// A small, explicit scheduling policy. Times are absolute UTC milliseconds;
// intervals are elapsed minutes, independent of timezone and daylight saving.
import { DEFAULT_REVIEW, validateReview } from './preferences.js';
import { nextTrackedRatings, DIFFICULT_WINDOW } from './difficult-cards.js';

export const MINUTE = 60_000;
const DAY = 24 * 60;
export const RATINGS = ['again', 'okay', 'good'];

/** Non-throwing guard for schedules, including bounded optional difficulty evidence. */
export function isReview(value) {
  return value && Number.isFinite(value.dueAt) && value.dueAt >= 0
    && Number.isFinite(value.lastReviewedAt) && value.lastReviewedAt >= 0
    && Number.isFinite(value.intervalMinutes) && value.intervalMinutes > 0
    && Number.isSafeInteger(value.reviews) && value.reviews > 0
    && RATINGS.includes(value.lastRating)
    && (value.recentRatings === undefined || (Array.isArray(value.recentRatings) && value.recentRatings.length > 0
      && value.recentRatings.length <= Math.min(DIFFICULT_WINDOW, value.reviews)
      && value.recentRatings.every(rating => RATINGS.includes(rating)) && value.recentRatings.at(-1) === value.lastRating))
    && (value.difficultyResetAtReview === undefined || (Number.isSafeInteger(value.difficultyResetAtReview)
      && value.difficultyResetAtReview >= 0 && value.difficultyResetAtReview <= value.reviews));
}

/** Return a new card with the next schedule; timestamps are epoch ms, intervals are minutes. */
export function scheduleReview(card, rating, now = Date.now(), configuration = DEFAULT_REVIEW) {
  if (!RATINGS.includes(rating)) throw new Error('Unknown recall rating.');
  const policy = validateReview(configuration);
  const previous = card.review?.intervalMinutes || 0;
  const intervalMinutes = Math.min(policy.maxDays * DAY, rating === 'again' ? policy.againMinutes
    : rating === 'okay' ? Math.max(policy.okayDays * DAY, Math.round(previous * policy.okayMultiplier))
      : Math.max(policy.goodDays * DAY, Math.round(previous * policy.goodMultiplier)));
  return { ...card, review: {
    dueAt: now + intervalMinutes * MINUTE,
    lastReviewedAt: now,
    intervalMinutes,
    reviews: (card.review?.reviews || 0) + 1,
    lastRating: rating,
    recentRatings: nextTrackedRatings(card.review, rating),
    ...(card.review?.difficultyResetAtReview === undefined ? {} : { difficultyResetAtReview: card.review.difficultyResetAtReview })
  } };
}

/** Keep library order; new cards and cards due exactly at now are eligible. */
export function getDueCards(cards, now = Date.now()) {
  return cards.filter(card => !card.review || card.review.dueAt <= now);
}

/** Earliest future due timestamp (epoch ms), or null when none exists. */
export function getNextReviewAt(cards, now = Date.now()) {
  const future = cards.filter(card => card.review?.dueAt > now).map(card => card.review.dueAt);
  return future.length ? Math.min(...future) : null;
}

/** Human-readable elapsed interval; display only, never parse this back into a schedule. */
export function formatInterval(minutes) {
  if (minutes < 60) return `${minutes} min`;
  if (minutes < DAY) return `${Math.round(minutes / 60)} hr`;
  return `${Math.round(minutes / DAY * 10) / 10} days`;
}
