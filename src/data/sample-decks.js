// Compatibility exports for existing tests/consumers. The browser loads this catalog
// through modules/learning/sample-decks.js so JSON configuration is the only source.
import catalog from '../../data/decks.json' with { type: 'json' };
import { createSampleDecks as copySamples } from '../modules/learning/sample-decks.js';
export const sampleDecks = catalog.decks;
export const createSampleDecks = (existing = []) => copySamples(existing, sampleDecks);
