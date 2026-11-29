import { isLibrary } from '../domain/library.js';

// Keep the original key so existing users retain their decks. Version 2 adds
// optional per-card review records; cards without one are new and due now.
const KEY = 'still.library.v1';

/** Legacy browser-format adapter for migration/tests; signed-in saves use account-api.js. */
export function createDeckRepository(storage, seed) {
  return {
    /** Read v1/v2 libraries without deleting or migrating the user's original storage. */
    load() {
      const saved = storage.getItem(KEY);
      if (saved === null) return structuredClone(seed);
      const parsed = JSON.parse(saved);
      if (![1, 2].includes(parsed?.version) || !isLibrary(parsed.decks)) throw new Error('The saved library has an unsupported format.');
      return parsed.decks;
    },
    /** Write the legacy v2 envelope; this is not the signed-in persistence path. */
    save(decks) {
      if (!isLibrary(decks)) throw new Error('Invalid library.');
      storage.setItem(KEY, JSON.stringify({ version: 2, decks }));
    }
  };
}
