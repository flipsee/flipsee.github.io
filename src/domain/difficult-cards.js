export const DIFFICULT_WINDOW = 8;
export const DIFFICULT_MISSES = 3;

/** Available evidence since rewrite reset; legacy lastRating never implies older misses. */
export function trackedRatings(review) {
  if (!review) return [];
  const known = review.recentRatings || [review.lastRating];
  const sinceReset = review.reviews - (review.difficultyResetAtReview || 0);
  return sinceReset > 0 ? known.slice(-Math.min(sinceReset, DIFFICULT_WINDOW)) : [];
}

/** Detect repeated misses after the latest two-good recovery within the bounded window. */
export function difficultyInfo(card) {
  const ratings = trackedRatings(card.review);
  let start = 0;
  for (let index = 1; index < ratings.length; index++) {
    if (ratings[index - 1] === 'good' && ratings[index] === 'good') start = index + 1;
  }
  const evidence = ratings.slice(start);
  const misses = evidence.filter(rating => rating === 'again').length;
  return { difficult: misses >= DIFFICULT_MISSES, misses, tracked: evidence.length };
}

/** Boolean convenience predicate for filtering existing cards. */
export function isDifficult(card) { return difficultyInfo(card).difficult; }

/** Start fresh evidence after rewriting without changing lifetime reviews or due dates. */
export function resetDifficulty(card) {
  return card.review ? { ...card, review: { ...card.review, difficultyResetAtReview: card.review.reviews } } : { ...card };
}

/** Append one scheduled-review rating and retain only the configured evidence window. */
export function nextTrackedRatings(review, rating) {
  return [...(review?.recentRatings || (review ? [review.lastRating] : [])), rating].slice(-DIFFICULT_WINDOW);
}

/** Explain the computed evidence; kids-mode wording is applied in the UI layer. */
export function difficultyReason(card) {
  const info = difficultyInfo(card);
  return `Missed ${info.misses} of the last ${info.tracked} tracked scheduled reviews. Try splitting the card into one fact, adding a concrete example, or rewriting an ambiguous question.`;
}
