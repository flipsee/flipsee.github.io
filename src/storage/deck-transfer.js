import { createCard, createDeck, isLibrary } from '../domain/library.js';
import { correctChoices } from '../domain/card-types.js';
import { isReview } from '../domain/review-schedule.js';
import { parseTags } from '../domain/tags.js';

export const MAX_TRANSFER_BYTES = 10 * 1024 * 1024;
const COLUMNS = ['csv_encoding', 'deck', 'description', 'deck_key', 'type', 'question', 'answer', 'choices', 'correct_choices', 'shuffle_choices', 'explanation', 'image_data', 'image_alt', 'image_side', 'review', 'tags'];
const bytes = text => new TextEncoder().encode(text).length;

/** Parse comma-separated UTF-8 text with BOM, escaped quotes and multiline quoted fields. */
export function parseCsv(text) {
  const rows = []; let row = []; let field = ''; let quoted = false; let closed = false;
  text = text.replace(/^\uFEFF/, '');
  const finishField = () => { row.push(field); field = ''; closed = false; };
  const finishRow = () => { finishField(); if (row.some(value => value.trim())) rows.push(row); row = []; };
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') { field += '"'; index++; }
        else { quoted = false; closed = true; }
      } else field += char;
    } else if (char === ',') finishField();
    else if (char === '\r' || char === '\n') { finishRow(); if (char === '\r' && text[index + 1] === '\n') index++; }
    else if (char === '"' && !field && !closed) quoted = true;
    else if (char === '"' || closed) throw new Error(`Invalid CSV near record ${rows.length + 1}: check the quotation marks.`);
    else field += char;
  }
  if (quoted) throw new Error('Invalid CSV: a quoted field is not closed.');
  if (field || row.length || closed) finishRow();
  if (rows.length > 10001) throw new Error('Import at most 10,000 CSV records at a time.');
  return rows;
}

/** Decode an optional structured CSV cell with a field-specific import error. */
function jsonField(value, fallback, label) {
  if (!value.trim()) return fallback;
  try { return JSON.parse(value); } catch { throw new Error(`${label} must contain valid JSON.`); }
}

/** Copy only supported authored fields with a fresh ID; validate optional review schedules. */
function copyCard(source) {
  if (!source || typeof source.question !== 'string' || typeof source.answer !== 'string') throw new Error('Every card needs text question and answer fields.');
  const card = createCard(source.question, source.answer, undefined, {
    type: source.type || 'basic', choices: source.choices, tags: source.tags,
    correctChoices: source.correctChoices === undefined && source.type === 'choice' ? [source.correctChoice] : source.correctChoices,
    shuffleChoices: source.shuffleChoices, explanation: source.explanation,
    imageData: source.imageData, imageAlt: source.imageAlt, imageSide: source.imageSide
  });
  if (source.review !== undefined) {
    if (!isReview(source.review)) throw new Error('This card has an invalid review schedule.');
    card.review = structuredClone(source.review);
  }
  return card;
}

/** Group CSV rows by deck_key/name and convert one-based option numbers to internal indices. */
function readCsv(text, defaultName) {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error('The CSV needs a header and at least one card.');
  const aliases = { front: 'question', back: 'answer', deck_name: 'deck' };
  const headers = rows.shift().map(value => { const key = value.trim().toLowerCase(); return aliases[key] || key; });
  if (new Set(headers).size !== headers.length) throw new Error('CSV column headers must be unique.');
  if (!headers.includes('question') || !headers.includes('answer')) throw new Error('Include question and answer columns (or front and back) in the CSV header.');
  const decks = new Map();
  for (const [index, values] of rows.entries()) {
    try {
      if (values.length !== headers.length) throw new Error(`Expected ${headers.length} columns but found ${values.length}.`);
      const record = Object.fromEntries(headers.map((header, column) => [header, values[column]]));
      if (record.csv_encoding === 'apostrophe-v1') for (const key of Object.keys(record)) if (record[key].startsWith("'")) record[key] = record[key].slice(1);
      const name = record.deck?.trim() || defaultName;
      const key = record.deck_key ? `key:${record.deck_key}` : `name:${name}`;
      if (!decks.has(key)) decks.set(key, createDeck(name, record.description || ''));
      const deck = decks.get(key);
      if (deck.name !== name || deck.description !== (record.description || '').trim()) throw new Error('Rows in one deck must use the same name and description.');
      // Our export includes a metadata-only row for an empty deck.
      if (record.csv_encoding === 'apostrophe-v1' && !record.type && !record.question && !record.answer) continue;
      let shuffleChoices;
      if (record.shuffle_choices?.trim()) {
        if (!['true', 'false'].includes(record.shuffle_choices.trim().toLowerCase())) throw new Error('shuffle_choices must be true or false.');
        shuffleChoices = record.shuffle_choices.trim().toLowerCase() === 'true';
      }
      const type = record.type?.trim().toLowerCase() || 'basic';
      const correct = jsonField(record.correct_choices || '', undefined, 'correct_choices');
      if (correct !== undefined && (!Array.isArray(correct) || !correct.every(value => Number.isInteger(value) && value >= 1))) throw new Error('correct_choices must be a JSON array of option numbers, starting at 1.');
      const source = { type, question: record.question, answer: record.answer,
        choices: jsonField(record.choices || '', undefined, 'choices'), correctChoices: correct?.map(value => value - 1),
        shuffleChoices, explanation: record.explanation || '', imageData: record.image_data,
        imageAlt: record.image_alt, imageSide: record.image_side || 'question',
        review: jsonField(record.review || '', undefined, 'review'),
        tags: record.tags?.trim().startsWith('[') ? jsonField(record.tags, [], 'tags') : parseTags(record.tags || '') };
      deck.cards.push(copyCard(source));
    } catch (error) { throw new Error(`CSV record ${index + 2}: ${error.message}`); }
  }
  return [...decks.values()];
}

/**
 * Parse/validate an entire transfer file before any account mutation; throws atomically.
 * Import creates new identities and excludes personal settings, study state and rewards.
 * The 10 MB file bound is distinct from the server's 5 MB account-request limit.
 */
export function readDeckFile(text, format, defaultName = 'Imported deck') {
  if (typeof text !== 'string' || bytes(text) > MAX_TRANSFER_BYTES) throw new Error('Choose a file up to 10 MB.');
  let decks;
  if (format === 'csv') decks = readCsv(text, defaultName);
  else if (format === 'json') {
    let parsed;
    try { parsed = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { throw new Error('This file is not valid JSON.'); }
    if (parsed?.format !== 'still-decks' || parsed.version !== 1 || !isLibrary(parsed.decks) || !parsed.decks.length) throw new Error('Choose a valid Still deck backup (version 1).');
    decks = parsed.decks.map(source => ({ ...createDeck(source.name, source.description), cards: source.cards.map(copyCard) }));
  } else throw new Error('Choose a CSV or JSON file.');
  if (!decks.length) throw new Error('No decks were found in this file.');
  if (decks.reduce((sum, deck) => sum + deck.cards.length, 0) > 10000) throw new Error('Import at most 10,000 cards at a time.');
  return decks;
}

/** Clone content and optionally retain schedules; never mutate the import preview/library. */
export function decksForImport(decks, keepReviews = false) {
  return decks.map(deck => ({ ...deck, cards: deck.cards.map(card => {
    const { review, ...content } = structuredClone(card);
    return keepReviews && review ? { ...content, review } : content;
  }) }));
}

/** Quote a CSV field and reversibly protect formula-looking text for spreadsheet readers. */
function csvCell(value) {
  value = String(value ?? '');
  // Spreadsheet applications must treat user-authored formulas as literal card text.
  if (/^\s*[=+\-@]|^[\t\r\n']/.test(value)) value = "'" + value;
  return '"' + value.replace(/"/g, '""') + '"';
}

/** Export version-1 deck content only; account-wide history/rewards require a DB backup. */
export function exportDeckFile(decks, format = 'json', includeReviews = true) {
  if (!isLibrary(decks) || !decks.length) throw new Error('Select at least one valid deck to export.');
  const content = decksForImport(decks, includeReviews).map(deck => ({ id: deck.id, name: deck.name, description: deck.description, cards: deck.cards }));
  if (format === 'json') return { text: JSON.stringify({ format: 'still-decks', version: 1, decks: content }), mime: 'application/json', extension: 'json' };
  if (format !== 'csv') throw new Error('Choose CSV or JSON for export.');
  const rows = [COLUMNS];
  for (const deck of content) for (const card of deck.cards.length ? deck.cards : [null]) {
    rows.push(['apostrophe-v1', deck.name, deck.description, deck.id, card?.type || (card ? 'basic' : ''), card?.question || '', card?.answer || '',
      card?.type === 'choice' ? JSON.stringify(card.choices) : '', card?.type === 'choice' ? JSON.stringify(correctChoices(card).map(index => index + 1)) : '',
      card?.type === 'choice' ? String(card.shuffleChoices !== false) : '', card?.explanation || '', card?.imageData || '', card?.imageAlt || '', card?.imageSide || '', card?.review ? JSON.stringify(card.review) : '', card ? JSON.stringify(card.tags || []) : '']);
  }
  return { text: '\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n', mime: 'text/csv;charset=utf-8', extension: 'csv' };
}
