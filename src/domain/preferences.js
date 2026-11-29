export const DEFAULT_REVIEW = Object.freeze({
  againMinutes: 10, okayDays: 1, goodDays: 3,
  okayMultiplier: 1.2, goodMultiplier: 2.5, maxDays: 365
});
export const DEFAULT_PREFERENCES = Object.freeze({
  voiceURI: '', readingSpeed: 1, autoRead: 'off', randomizeOrder: false,
  dailyLimit: 0, dailySessionGoal: 1, keyboardHints: true, appearance: 'system', kidsMode: false, review: DEFAULT_REVIEW
});

/** Validate future scheduling intervals/multipliers; return only supported policy fields. */
export function validateReview(review) {
  if (!review || Object.keys(DEFAULT_REVIEW).some(key => !Number.isFinite(review[key]) || review[key] <= 0)) {
    throw new Error('Review intervals and multipliers must be positive numbers.');
  }
  if (review.againMinutes < 1 || review.okayDays * 1440 < 1 || review.goodDays * 1440 < 1) {
    throw new Error('Review intervals must be at least one minute.');
  }
  if (review.againMinutes >= review.okayDays * 1440 || review.okayDays >= review.goodDays) {
    throw new Error('Retry must be shorter than partly recalled, which must be shorter than recalled.');
  }
  if (review.okayMultiplier <= 1 || review.goodMultiplier <= review.okayMultiplier || review.goodMultiplier > 100) {
    throw new Error('Multipliers must grow intervals: partly recalled above 1, recalled higher, up to 100.');
  }
  if (review.maxDays < review.goodDays || review.maxDays > 36500) {
    throw new Error('The maximum interval must cover the initial recalled interval and be at most 36,500 days.');
  }
  return Object.fromEntries(Object.keys(DEFAULT_REVIEW).map(key => [key, review[key]]));
}

/** Validate account settings and default optional fields introduced after older releases. */
export function validatePreferences(value) {
  if (!value || typeof value.voiceURI !== 'string' || value.voiceURI.length > 2000
    || ![0.75, 1, 1.25].includes(value.readingSpeed)
    || !['off', 'questions', 'answers', 'both'].includes(value.autoRead)
    || typeof value.randomizeOrder !== 'boolean' || typeof value.keyboardHints !== 'boolean'
    || (value.kidsMode !== undefined && typeof value.kidsMode !== 'boolean')
    || (value.dailySessionGoal !== undefined && (!Number.isSafeInteger(value.dailySessionGoal) || value.dailySessionGoal < 1 || value.dailySessionGoal > 5))
    || !Number.isSafeInteger(value.dailyLimit) || value.dailyLimit < 0 || value.dailyLimit > 10000
    || !['light', 'dark', 'system'].includes(value.appearance)) {
    throw new Error('Choose valid preferences. Daily limit must be a whole number from 0 to 10,000.');
  }
  return { ...Object.fromEntries(Object.keys(DEFAULT_PREFERENCES).map(key => [key, value[key]])), dailySessionGoal: value.dailySessionGoal ?? 1, kidsMode: value.kidsMode ?? false, review: validateReview(value.review) };
}

/** Legacy unpadded local-day key for session persistence, not sortable statistics dates. */
export function localDay(timestamp = Date.now()) {
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

/** Count current cards last reviewed today (including imported schedules), not review events. */
export function getDailyProgress(decks, limit, now = Date.now()) {
  const today = localDay(now);
  const completed = decks.reduce((total, deck) => total + deck.cards.filter(card => card.review && localDay(card.review.lastReviewedAt) === today).length, 0);
  return { completed, remaining: limit ? Math.max(0, limit - completed) : Infinity, reached: Boolean(limit && completed >= limit) };
}
