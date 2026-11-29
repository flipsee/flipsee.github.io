import { isReview } from './review-schedule.js';
import { validateCardContent, clozeText, choiceAnswer } from './card-types.js';
import { normalizeTags } from './tags.js';

// Pure library operations. No DOM or persistence dependencies.
/** Create a validated empty deck with a new identity; does not save it. */
export function createDeck(name, description = '') {
  if (!name.trim()) throw new Error('Please give your deck a name.');
  if (name.trim().length > 80 || description.trim().length > 240) throw new Error('Use at most 80 characters for the deck name and 240 for its description.');
  return { id: crypto.randomUUID(), name: name.trim(), description: description.trim(), cards: [] };
}

/** Return renamed metadata while preserving deck identity, cards and sample markers. */
export function updateDeck(deck, name, description = '') {
  const validated = createDeck(name, description);
  return { ...deck, name: validated.name, description: validated.description };
}

/** Remove a deck, replacing the last one with an empty deck to preserve account validity. */
export function removeDeck(decks, deckId) {
  if (!decks.some(deck => deck.id === deckId)) throw new Error('This deck no longer exists. Load the latest data.');
  const remaining = decks.filter(deck => deck.id !== deckId);
  return remaining.length ? remaining : [createDeck('My first deck')];
}

/**
 * Normalize and validate authored card content, deriving cloze/choice answers.
 * Unused type-specific fields are cleared; schedules are intentionally absent.
 * Use upsertCard() with the existing ID when editing to preserve its review record.
 */
export function createCard(question, answer, id = crypto.randomUUID(), options = {}) {
  const type = options.type || 'basic';
  const card = { id, question: question?.trim(), answer: answer?.trim() || '', type, tags: normalizeTags(options.tags),
    imageData: type === 'image' ? options.imageData : '',
    imageAlt: type === 'image' ? options.imageAlt?.trim() : '',
    imageSide: type === 'image' ? options.imageSide : 'question',
    choices: type === 'choice' && Array.isArray(options.choices) ? options.choices.map(value => typeof value === 'string' ? value.trim() : value) : [],
    correctChoice: type === 'choice' ? options.correctChoice : null,
    correctChoices: type === 'choice' ? (options.correctChoices === undefined ? [options.correctChoice] : structuredClone(options.correctChoices)) : [],
    shuffleChoices: type === 'choice' && options.shuffleChoices !== undefined ? options.shuffleChoices : true,
    explanation: type === 'choice' ? (typeof options.explanation === 'string' ? options.explanation.trim() : options.explanation ?? '') : '' };
  if (type === 'choice') {
    card.correctChoice = Array.isArray(card.correctChoices) ? card.correctChoices[0] : undefined;
    card.answer = choiceAnswer(card);
  }
  validateCardContent(card);
  if (type === 'cloze') card.answer = clozeText(card.question, true);
  return card;
}

/** Merge content immutably by card ID; omitted fields (notably review) remain unchanged. */
export function upsertCard(deck, card) {
  const exists = deck.cards.some(item => item.id === card.id);
  return { ...deck, cards: exists ? deck.cards.map(item => item.id === card.id ? { ...item, ...card } : item) : [...deck.cards, card] };
}

/** Remove content only; the caller must rebuild queues and retain independent history. */
export function removeCard(deck, cardId) {
  return { ...deck, cards: deck.cards.filter(card => card.id !== cardId) };
}

/** Non-throwing structural/content guard for saved/imported libraries; no normalization. */
export function isLibrary(value) {
  return Array.isArray(value) && value.every(deck => deck && typeof deck.id === 'string' && typeof deck.name === 'string' && typeof deck.description === 'string' && Array.isArray(deck.cards) && deck.cards.every(card => {
    if (!card || !['id', 'question', 'answer'].every(key => typeof card[key] === 'string') || (card.review !== undefined && !isReview(card.review))) return false;
    try { validateCardContent(card); return true; } catch { return false; }
  }));
}
