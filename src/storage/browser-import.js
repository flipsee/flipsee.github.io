import { createDeckRepository } from './deck-repository.js';
import { createPreferencesRepository } from './preferences-repository.js';
import { newAccountData, validateAccountData } from '../domain/account-data.js';
import { DEFAULT_PREFERENCES } from '../domain/preferences.js';

/** Read legacy browser libraries without modifying them or assigning them to an account. */
export function browserLibraries(storage) {
  const directory = storage.getItem('still.profiles.v1');
  if (directory !== null) {
    const parsed = JSON.parse(directory);
    if (parsed?.version !== 1 || !Array.isArray(parsed.profiles)) throw new Error('The browser profile list could not be read.');
    return parsed.profiles.map(profile => {
      if (!/^[a-zA-Z0-9_-]{1,80}$/.test(profile.id)) throw new Error('Invalid browser profile.');
      const record = JSON.parse(storage.getItem(`still.profile.${profile.id}.v1`));
      return { id: profile.id, name: profile.name, data: validateAccountData(record.data) };
    });
  }
  if (storage.getItem('still.library.v1') === null) return [];
  const decks = createDeckRepository(storage, []).load();
  let preferences;
  try { preferences = createPreferencesRepository(storage).load(); } catch { preferences = DEFAULT_PREFERENCES; }
  return [{ id: 'legacy', name: 'Existing browser library', data: newAccountData(decks, preferences) }];
}

/** Clone legacy content with fresh IDs; never transfer sessions, account history or rewards. */
export function mergeBrowserLibrary(current, source, includeSettings = false) {
  const imported = source.decks.map(deck => ({ ...structuredClone(deck), id: crypto.randomUUID(),
    cards: deck.cards.map(card => ({ ...structuredClone(card), id: crypto.randomUUID() }))
  }));
  return { decks: [...current.decks, ...imported], preferences: structuredClone(includeSettings ? source.preferences : current.preferences), study: null };
}
