/** All feature shortcuts and navigation share the same modal boundary. */
export function hasOpenDialog(document = globalThis.document) {
  return document.querySelector('dialog[open]') !== null;
}

/** Serialize global dialogs and flush drafts before allowing workspace-wide actions. */
export function createGlobalActionGuard({ isBlocked, flush, onStatus }) {
  let opening = false;
  return {
    get busy() { return opening; },
    async run(open) {
      if (opening || isBlocked()) { onStatus('Finish the current save or close the open dialog first.'); return false; }
      opening = true;
      try {
        if (!await flush()) { onStatus('Save the current worksheet successfully before opening workspace actions.'); return false; }
        await open();
        return true;
      } catch (error) { onStatus(error.message); return false; }
      finally { opening = false; }
    }
  };
}
