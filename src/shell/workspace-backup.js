import { exportBackup, readBackup, MAX_BACKUP_BYTES } from '../shared/storage/backup.js';
import { downloadDeckFile } from '../ui/deck-transfer.js';

/** Full-workspace portability stays separate from additive learning deck transfer. */
export function connectWorkspaceBackup({ repository, onRestore, onStatus, canOpen = () => true, requestOpen = open => open() }) {
  const $ = id => document.getElementById(id);
  const dialog = $('workspace-backup-dialog');
  let preview; let revision; let version = 0; let busy = false;
  function reset() {
    version++; preview = null;
    $('restore-workspace-file').value = '';
    $('workspace-backup-preview').textContent = '';
    $('workspace-backup-error').textContent = '';
    $('restore-workspace').disabled = true;
  }
  function setBusy(value) {
    busy = value;
    for (const id of ['download-workspace', 'restore-workspace-file', 'close-workspace-backup']) $(id).disabled = value;
    $('restore-workspace').disabled = value || !preview;
  }
  $('workspace-backup').addEventListener('click', () => requestOpen(() => { if (!busy && canOpen()) { reset(); dialog.showModal(); } }));
  $('close-workspace-backup').addEventListener('click', () => { if (!busy) dialog.close(); });
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  dialog.addEventListener('close', reset);
  $('download-workspace').addEventListener('click', async () => {
    if (busy) return;
    setBusy(true); $('workspace-backup-error').textContent = '';
    try {
      const file = exportBackup(await repository.exportWorkspace());
      downloadDeckFile(file, `shiori-workspace-${new Date().toISOString().slice(0, 10)}`);
      onStatus('Workspace backup downloaded. Keep it somewhere safe.');
    } catch (error) { $('workspace-backup-error').textContent = error.message; }
    finally { setBusy(false); }
  });
  $('restore-workspace-file').addEventListener('change', async () => {
    const read = ++version; preview = null; $('restore-workspace').disabled = true;
    $('workspace-backup-preview').textContent = ''; $('workspace-backup-error').textContent = '';
    const file = $('restore-workspace-file').files?.[0]; if (!file) return;
    try {
      if (file.size > MAX_BACKUP_BYTES) throw new Error('Choose a backup up to 50 MB.');
      const workspace = readBackup(await file.text());
      const current = await repository.session();
      if (read !== version || !dialog.open) return;
      preview = workspace; revision = current.revision;
      const cards = workspace.data.decks.reduce((sum, deck) => sum + deck.cards.length, 0);
      $('workspace-backup-preview').textContent = `Ready to replace this workspace with ${workspace.data.decks.length} deck(s), ${cards} card(s), ${workspace.events.length} recorded review(s), ${workspace.rewards.filter(item => item.completedDay).length} completed session(s), ${workspace.shared.worksheets.length} saved decision(s), and ${workspace.shared.routines?.length || 0} saved routine(s). Preferences and saved study position will also be replaced.`;
      $('restore-workspace').disabled = false;
    } catch (error) { if (read === version && dialog.open) $('workspace-backup-error').textContent = error.message; }
  });
  $('restore-workspace').addEventListener('click', async () => {
    if (!preview || busy || !confirm('Replace all data in this browser workspace with this backup? Download your current backup first. This cannot be undone.')) return;
    setBusy(true);
    let restored = false;
    try {
      const result = await repository.restoreWorkspace(preview, revision);
      restored = true;
      await onRestore(result);
      dialog.close(); onStatus('Workspace restored and saved on this device.');
    } catch (error) {
      if (error.status === 409) preview = null;
      $('workspace-backup-error').textContent = restored ? 'The backup was restored, but the view could not refresh. Reload Shiori.'
        : error.status === 409 ? 'This workspace changed after the preview. Select the backup file again to review the replacement before restoring.' : error.message;
    } finally { setBusy(false); }
  });
  return { get busy() { return busy; } };
}
