import { validTags } from './tags.js';

export const CARD_TYPES = { basic: 'Basic front/back', cloze: 'Cloze deletion', image: 'Image card', typed: 'Typed answer', choice: 'Multiple choice' };
export const MAX_IMAGE_BYTES = 512 * 1024;

/** Replace all {{answer}} blanks together; never interpolate card text as HTML. */
export function clozeText(text, revealed = false) {
  return text.replace(/\{\{([^{}]+)\}\}/g, (_, answer) => revealed ? answer : '[…]');
}

/** Shared visible-side text for rendering and speech, including hidden cloze blanks. */
export function cardText(card, revealed = false) {
  return card.type === 'cloze' ? clozeText(card.question, revealed) : revealed ? card.answer : card.question;
}

/** Compare typed answers after Unicode/case/whitespace normalization, not fuzzy spelling. */
export function matchesAnswer(attempt, answer) {
  const normalize = value => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
  return normalize(attempt) === normalize(answer);
}

/** Read zero-based correct indices, including legacy single-correctChoice cards. */
export function correctChoices(card) {
  return card.correctChoices === undefined ? [card.correctChoice] : card.correctChoices;
}

/** Derive canonical answer text in authored option order, not shuffled display order. */
export function choiceAnswer(card) {
  const correct = correctChoices(card);
  return Array.isArray(correct) ? [...correct].sort((a, b) => a - b).map(index => card.choices[index]).join('\n') : '';
}

/** Require exactly the correct index set; partial answers and duplicates do not match. */
export function isCorrectSelection(card, selected) {
  const correct = correctChoices(card);
  return Array.isArray(selected) && selected.length === correct.length
    && new Set(selected).size === selected.length && selected.every(index => correct.includes(index));
}

/** Deterministic option-index permutation stable through reveal/reload for a session seed. */
export function choiceOrder(card, seed = 'legacy') {
  const order = card.choices.map((_, index) => index);
  if (card.shuffleChoices === false) return order;
  let hash = 2166136261;
  for (const char of `${seed}:${card.id}`) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  for (let index = order.length - 1; index > 0; index--) {
    hash += 0x6D2B79F5;
    let value = Math.imul(hash ^ hash >>> 15, 1 | hash);
    value ^= value + Math.imul(value ^ value >>> 7, 61 | value);
    const swap = Math.floor(((value ^ value >>> 14) >>> 0) / 4294967296 * (index + 1));
    [order[index], order[swap]] = [order[swap], order[index]];
  }
  return order;
}

/** Bound embedded raster data URLs by format/encoded size; this does not decode image bytes. */
export function validImage(value) {
  return typeof value === 'string' && /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)
    && value.length <= Math.ceil(MAX_IMAGE_BYTES / 3) * 4 + 40;
}

/** Throw on invalid type-specific content; missing type means legacy basic front/back. */
export function validateCardContent(card) {
  if (card.tags !== undefined && !validTags(card.tags)) throw new Error('Choose valid tags: up to 10 distinct names of at most 40 characters.');
  const type = card.type ?? 'basic';
  if (!Object.hasOwn(CARD_TYPES, type)) throw new Error('Choose a supported card type.');
  if (typeof card.question !== 'string' || !card.question.trim()) throw new Error('Please enter a question or cloze text.');
  if (type === 'cloze') {
    const blanks = [...card.question.matchAll(/\{\{([^{}]+)\}\}/g)];
    if (!blanks.length || blanks.some(match => !match[1].trim()) || /[{}]/.test(card.question.replace(/\{\{([^{}]+)\}\}/g, ''))) {
      throw new Error('Mark each hidden answer with {{double braces}}, for example: The capital is {{Paris}}.');
    }
  } else if (type !== 'choice' && (typeof card.answer !== 'string' || !card.answer.trim())) throw new Error('Please fill in both the question and the answer.');
  if (type === 'image' && (!validImage(card.imageData) || typeof card.imageAlt !== 'string' || !card.imageAlt.trim() || !['question', 'answer'].includes(card.imageSide))) {
    throw new Error('Choose a PNG, JPEG, GIF or WebP image up to 512 KB, add an image description, and choose its side.');
  }
  if (type === 'choice') {
    if (!Array.isArray(card.choices) || card.choices.length < 2 || card.choices.length > 6
      || !card.choices.every(option => typeof option === 'string' && option.trim() && option.length <= 500)
      || new Set(card.choices.map(option => option.trim().normalize('NFKC').toLowerCase())).size !== card.choices.length) {
      throw new Error('Enter 2 to 6 distinct choices, up to 500 characters each.');
    }
    const correct = correctChoices(card);
    if (!Array.isArray(correct) || !correct.length || new Set(correct).size !== correct.length
      || !correct.every(index => Number.isInteger(index) && index >= 0 && index < card.choices.length)
      || (card.correctChoice !== undefined && card.correctChoice !== correct[0])
      || card.answer !== choiceAnswer(card)) throw new Error('Choose the correct option or options from the choices you entered.');
    if (card.shuffleChoices !== undefined && typeof card.shuffleChoices !== 'boolean') throw new Error('Choose whether to shuffle answer options.');
    if (card.explanation !== undefined && (typeof card.explanation !== 'string' || card.explanation.length > 5000)) throw new Error('Use an explanation of at most 5000 characters.');
  }
}
