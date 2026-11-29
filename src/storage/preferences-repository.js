import { DEFAULT_PREFERENCES, validatePreferences } from '../domain/preferences.js';

export const PREFERENCES_KEY = 'still.preferences.v1';

/** Legacy localStorage preferences adapter, retained for browser-data imports and tests. */
export function createPreferencesRepository(storage) {
  return {
    load() {
      const saved = storage.getItem(PREFERENCES_KEY);
      if (saved === null) return structuredClone(DEFAULT_PREFERENCES);
      const parsed = JSON.parse(saved);
      if (parsed?.version !== 1) throw new Error('Unsupported settings format.');
      return validatePreferences(parsed.preferences);
    },
    save(preferences) {
      storage.setItem(PREFERENCES_KEY, JSON.stringify({ version: 1, preferences: validatePreferences(preferences) }));
    }
  };
}
