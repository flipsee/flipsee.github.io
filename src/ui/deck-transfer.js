import { readDeckFile, exportDeckFile, decksForImport, MAX_TRANSFER_BYTES } from '../storage/deck-transfer.js';

/** Download an in-memory transfer and release its object URL after the click is dispatched. */
export function downloadDeckFile(file, name) {
  const url = URL.createObjectURL(new Blob([file.text], { type: file.mime }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${name.replace(/[<>:"/\\|?*\u0000-\u001F]/g, '-').slice(0, 80) || 'decks'}.${file.extension}`;
  try { document.body.append(anchor); anchor.click(); }
  finally { anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

/** Bind preview/import/export; version reads so late file loads cannot cross account/dialog state. */
export function connectDeckTransfer({ getState, onImport, stopSpeech }) {
  const $ = id => document.getElementById(id);
  let preview = null; let version = 0; let importing = false;
  /** Invalidate pending reads before changing files, closing the dialog or starting over. */
  function clearPreview() {
    version++; preview = null;
    $('transfer-preview').textContent = '';
    $('transfer-error').textContent = '';
    $('transfer-import-submit').disabled = true;
  }
  $('open-transfer').addEventListener('click', () => {
    if (!getState()) return;
    stopSpeech(); clearPreview();
    $('transfer-file').value = ''; $('transfer-name').value = 'Imported deck';
    $('transfer-keep-reviews').checked = false;
    $('transfer-export-reviews').checked = true;
    $('transfer-export-scope').value = 'current'; $('transfer-export-format').value = 'json';
    $('transfer-dialog').showModal();
  });
  $('close-transfer').addEventListener('click', () => $('transfer-dialog').close());
  $('transfer-dialog').addEventListener('close', () => { clearPreview(); $('transfer-file').value = ''; });
  /** Parse locally first; only explicit submission calls the account save callback. */
  async function previewFile() {
    clearPreview();
    const requestVersion = version;
    const accountState = getState();
    const file = $('transfer-file').files?.[0];
    if (!file || !accountState) return;
    try {
      if (file.size > MAX_TRANSFER_BYTES) throw new Error('Choose a file up to 10 MB.');
      const format = file.name.split('.').pop().toLowerCase();
      if (!['csv', 'json'].includes(format)) throw new Error('Choose a CSV or JSON file.');
      const text = await file.text();
      if (requestVersion !== version || getState() !== accountState || !$('transfer-dialog').open) return;
      preview = readDeckFile(text, format, $('transfer-name').value.trim() || 'Imported deck');
      const cards = preview.reduce((sum, deck) => sum + deck.cards.length, 0);
      const names = preview.slice(0, 5).map(deck => deck.name).join(', ') + (preview.length > 5 ? ', …' : '');
      $('transfer-preview').textContent = `Ready to add ${preview.length} deck(s) with ${cards} card(s): ${names}. Existing decks will be kept. Re-importing adds another copy.`;
      $('transfer-import-submit').disabled = false;
    } catch (error) {
      if (requestVersion === version && getState() === accountState) $('transfer-error').textContent = error.message;
    }
  }
  $('transfer-file').addEventListener('change', previewFile);
  $('transfer-name').addEventListener('input', previewFile);
  $('transfer-import-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (!preview || !getState() || importing) return;
    importing = true;
    $('transfer-import-submit').disabled = true; $('transfer-error').textContent = '';
    try {
      await onImport(decksForImport(preview, $('transfer-keep-reviews').checked));
      $('transfer-dialog').close();
    } catch (error) {
      if (!getState()) return;
      $('transfer-error').textContent = error.message;
      $('transfer-import-submit').disabled = false;
    } finally { importing = false; }
  });
  $('transfer-export-form').addEventListener('submit', event => {
    event.preventDefault();
    const state = getState(); if (!state) return;
    try {
      const all = $('transfer-export-scope').value === 'all';
      const decks = all ? state.decks : state.decks.filter(deck => deck.id === state.activeDeckId);
      const file = exportDeckFile(decks, $('transfer-export-format').value, $('transfer-export-reviews').checked);
      downloadDeckFile(file, all ? 'still-decks' : decks[0].name);
      $('transfer-error').textContent = '';
    } catch (error) { $('transfer-error').textContent = error.message; }
  });
}
