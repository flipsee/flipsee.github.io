/** Installation never interrupts the workspace; updates wait for old app windows to close. */
export function connectPwa({ requestOpen = open => open() } = {}) {
  const $ = id => document.getElementById(id);
  const button = $('pwa-install'); const dialog = $('pwa-install-dialog'); const notice = $('pwa-notice');
  let prompt; let ready = false; let waiting = false; let failed = false;
  const standalone = matchMedia('(display-mode: standalone)');
  const installed = () => standalone.matches || navigator.standalone === true;
  const supported = 'serviceWorker' in navigator && globalThis.isSecureContext;
  function showInstall() { button.hidden = !supported || installed(); }
  function status() {
    notice.hidden = !supported;
    notice.textContent = waiting ? 'An update is ready. Close all Shiori windows, then reopen to apply it. Your saved work stays on this device.'
      : failed ? 'Offline setup could not finish. Keep Shiori open while online and choose Retry.'
      : ready ? navigator.onLine ? 'Ready for offline use on this device.' : 'You’re offline. Your tools and saved workspace are available.'
      : navigator.onLine ? 'Preparing Shiori for offline use…' : 'You’re offline. Reconnect to finish offline setup.';
    $('pwa-retry').hidden = !failed;
  }
  button.addEventListener('click', async () => {
    if (prompt) {
      const pending = prompt; prompt = null;
      try { await pending.prompt(); const result = await pending.userChoice; if (result.outcome === 'accepted') button.hidden = true; }
      catch { requestOpen(() => dialog.showModal()); }
    } else requestOpen(() => dialog.showModal());
  });
  $('pwa-install-close').addEventListener('click', () => dialog.close());
  globalThis.addEventListener('beforeinstallprompt', event => { event.preventDefault(); prompt = event; showInstall(); });
  globalThis.addEventListener('appinstalled', () => { prompt = null; button.hidden = true; dialog.close(); });
  standalone.addEventListener('change', showInstall);
  globalThis.addEventListener('online', status); globalThis.addEventListener('offline', status);
  async function register() {
    if (!supported) return;
    failed = false; status();
    try {
      const registration = await navigator.serviceWorker.register(new URL('../../service-worker.js', import.meta.url), { updateViaCache: 'none' });
      function observe() {
        waiting = Boolean(registration.waiting && navigator.serviceWorker.controller);
        ready = Boolean(registration.active);
        status();
      }
      function watch(worker) {
        if (!worker) return;
        worker.addEventListener('statechange', () => {
          if (worker.state === 'redundant' && !registration.active) failed = true;
          observe();
        });
      }
      watch(registration.installing);
      registration.addEventListener('updatefound', () => { watch(registration.installing); observe(); });
      observe();
      navigator.serviceWorker.ready.then(() => { ready = true; status(); });
    } catch { failed = true; status(); }
  }
  $('pwa-retry').addEventListener('click', register);
  showInstall(); status(); register();
  return { get open() { return dialog.open; } };
}
