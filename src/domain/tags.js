/** Canonical Unicode/lowercase unique tags with shared count/length bounds. */
export function normalizeTags(value = []) {
  if (!Array.isArray(value) || !value.every(tag => typeof tag === 'string')) throw new Error('Tags must be a list of names.');
  const tags = [...new Set(value.map(tag => tag.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()).filter(Boolean))];
  if (tags.length > 10 || tags.some(tag => tag.length > 40 || tag.includes(','))) throw new Error('Use up to 10 tags, each up to 40 characters, separated by commas.');
  return tags;
}

/** Parse the editor's comma-separated tag input using the same canonical rules. */
export function parseTags(text) { return normalizeTags(text.split(',')); }

/** Require already-canonical persisted tags; validation never silently rewrites input. */
export function validTags(tags) {
  try { return Array.isArray(tags) && JSON.stringify(normalizeTags(tags)) === JSON.stringify(tags); } catch { return false; }
}

/** Unique sorted topic choices for the current deck's study-mode picker. */
export function deckTags(deck) {
  return [...new Set(deck.cards.flatMap(card => card.tags || []))].sort((a, b) => a.localeCompare(b));
}
