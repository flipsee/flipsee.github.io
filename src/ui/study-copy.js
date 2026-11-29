import { STUDY_MODES } from '../domain/study-session.js';
import { difficultyReason } from '../domain/difficult-cards.js';

/** Presentation only: rating IDs/keyboard shortcuts remain identical in kids/adult modes. */
export function ratingOptions(kidsMode = false) {
  const labels = kidsMode ? ['Help me', 'Almost', 'Got it'] : ['Couldn’t recall', 'Partly recalled', 'Recalled'];
  const icons = kidsMode ? ['🤝', '🌱', '⭐'] : ['👎', '😐', '👍'];
  return ['again', 'okay', 'good'].map((rating, index) => ({ rating, label: labels[index], icon: icons[index], key: index + 1 }));
}

/** Rating-ID-to-label lookup for summaries/settings without changing scheduling semantics. */
export function ratingLabels(kidsMode = false) {
  return Object.fromEntries(ratingOptions(kidsMode).map(option => [option.rating, option.label]));
}

/** Child-friendly mode names layered over stable persisted mode identifiers. */
export function studyModeLabels(kidsMode = false) {
  return kidsMode ? { ...STUDY_MODES, due: 'Daily learning', cram: 'Practice all cards', missed: 'Let’s try again', tags: 'Practice by topic', difficult: 'A little more practice' } : STUDY_MODES;
}

/** Post-save encouragement; callers must not show success before a rating is persisted. */
export function encouragingRating(rating) {
  return { again: 'Let’s try again. You’re learning this!', okay: 'You’re learning this. A little more practice will help!', good: 'You got it! Nice work.' }[rating] || '';
}

/** Present difficulty evidence supportively without changing the underlying detection rule. */
export function difficultyMessage(card, kidsMode = false) {
  return kidsMode ? 'You’re learning this! A little more practice can help. You can also make the question clearer or add an example.' : difficultyReason(card);
}
