import { isLibrary } from '../../domain/library.js';

/** Static configuration stays relative to the module, including on project-subpath hosting. */
export async function loadSampleDecks(fetcher = globalThis.fetch.bind(globalThis)) {
  const response = await fetcher(new URL('../../../data/decks.json', import.meta.url));
  if (!response.ok) throw new Error('Sample decks could not be loaded. Check your connection and retry.');
  const catalog = await response.json();
  if (catalog.version !== 1 || !isLibrary(catalog.decks)) throw new Error('The sample deck configuration is invalid.');
  return catalog.decks;
}

export function createSampleDecks(existing, catalog) {
  const loaded = new Set(existing.map(deck => deck.sampleDeckId || deck.id));
  return catalog.filter(deck => !loaded.has(deck.id)).map(deck => ({
    ...structuredClone(deck), id: crypto.randomUUID(), sampleDeckId: deck.id,
    cards: deck.cards.map(card => ({ ...structuredClone(card), id: crypto.randomUUID() }))
  }));
}
