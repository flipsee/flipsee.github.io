/**
 * Bind the responsive inline disclosure once; CSS owns desktop/mobile visibility.
 * This is not a modal: no overlay or focus trap. Return close(focusId?) so successful
 * navigation can hide the panel and move focus, while failed saves leave it usable.
 */
export function connectMobileNavigation({ canInteract, stopSpeech }) {
  const $ = id => document.getElementById(id);
  let open = false;
  function close(focusId) {
    const wasOpen = open;
    open = false;
    $('app-shell').setAttribute('data-decks-open', 'false');
    $('toggle-decks').setAttribute('aria-expanded', 'false');
    if (wasOpen && focusId) $(focusId).focus();
  }
  $('toggle-decks').addEventListener('click', () => {
    if (!canInteract()) return;
    if (open) { close('toggle-decks'); return; }
    stopSpeech(); open = true;
    $('app-shell').setAttribute('data-decks-open', 'true');
    $('toggle-decks').setAttribute('aria-expanded', 'true');
    $('close-decks').focus();
  });
  $('close-decks').addEventListener('click', () => { if (canInteract()) close('toggle-decks'); });
  document.addEventListener('keydown', event => {
    if (open && event.key === 'Escape' && canInteract()) { event.preventDefault(); close('toggle-decks'); }
  });
  globalThis.matchMedia?.('(min-width: 701px)').addEventListener?.('change', event => { if (event.matches) close(); });
  return close;
}
