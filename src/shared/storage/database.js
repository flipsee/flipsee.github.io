const DATABASE = 'shiori.workspace';

/** A single record makes workspace, review and reward changes one atomic transaction. */
export function createDatabase({ indexedDB = globalThis.indexedDB, name = DATABASE } = {}) {
  let opening;
  function open() {
    if (opening) return opening;
    opening = new Promise((resolve, reject) => {
      if (!indexedDB) return reject(new Error('Browser storage is unavailable. Enable IndexedDB in a supported browser; your work has not been saved.'));
      const request = indexedDB.open(name, 1);
      let blocked = false;
      request.onupgradeneeded = () => request.result.createObjectStore('workspace');
      request.onerror = () => reject(request.error);
      request.onblocked = () => {
        blocked = true;
        reject(new Error('Close other Shiori tabs, then reload to finish upgrading browser storage.'));
      };
      request.onsuccess = () => {
        const db = request.result;
        if (blocked) { db.close(); return; }
        db.onversionchange = () => db.close();
        resolve(db);
      };
    });
    return opening;
  }
  return {
    async transact(change) {
      const db = await open();
      return new Promise((resolve, reject) => {
        let result; let failure; let tx;
        try { tx = db.transaction('workspace', 'readwrite'); }
        catch { reject(new Error('Browser storage changed in another tab. Reload Shiori before continuing.')); return; }
        tx.oncomplete = () => resolve(result);
        tx.onabort = () => reject(failure || new Error('Browser storage could not save your work. Free disk space or export a backup and retry.'));
        tx.onerror = () => {}; // onabort reports the final transaction failure.
        const store = tx.objectStore('workspace');
        const request = store.get('current');
        request.onsuccess = () => {
          try {
            const outcome = change(request.result);
            result = outcome.result;
            if (outcome.record) store.put(outcome.record, 'current');
          } catch (error) { failure = error; tx.abort(); }
        };
      });
    },
    async close() { if (opening) (await opening).close(); }
  };
}
