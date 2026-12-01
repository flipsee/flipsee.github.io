import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join, sep } from 'node:path';
import { createStaticApplication } from '../server/static-app.js';

// Optional real-browser regression check; no browser package or download is required.
const executable = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/opt/google/chrome/google-chrome'].find(path => path && existsSync(path));
if (!executable) throw new Error('Set CHROME_PATH to an installed Chromium browser.');
const root = resolve(import.meta.dirname, '..');
const temporaryRoot = resolve(tmpdir());
const profile = await mkdtemp(join(temporaryRoot, 'shiori-browser-'));
const server = createStaticApplication({ root, basePath: '/shiori' });
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = spawn(executable, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--no-sandbox', '--disable-dev-shm-usage',
  '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
let socket;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
try {
  const endpoint = await new Promise((resolve, reject) => {
    let output = '';
    let settled = false;
    const timer = setTimeout(() => reject(new Error(`Browser debugging endpoint did not start.\nExecutable: ${executable}\nBrowser output:\n${output.trim() || '(none)'}`)), 15000);
    browser.on('error', reject);
    browser.on('exit', code => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error(`Chromium exited before the debugging endpoint started (code ${code}).\nExecutable: ${executable}\nBrowser output:\n${output.trim() || '(none)'}`));
      }
    });
    browser.stderr.on('data', chunk => {
      output += chunk;
      const match = output.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) { settled = true; clearTimeout(timer); resolve(match[1]); }
    });
  });
  socket = new WebSocket(endpoint);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let id = 0; const pending = new Map(); const errors = []; const requests = [];
  socket.onmessage = message => {
    const value = JSON.parse(message.data);
    if (value.id) {
      const task = pending.get(value.id); if (!task) return;
      pending.delete(value.id); clearTimeout(task.timer);
      if (value.error) task.reject(new Error(`${task.method}: ${JSON.stringify(value.error)}`)); else task.resolve(value.result);
    } else if (value.method === 'Runtime.exceptionThrown') errors.push(value.params.exceptionDetails.exception?.description || value.params.exceptionDetails.text);
    else if (value.method === 'Network.requestWillBeSent') requests.push(value.params.request.url);
  };
  function send(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      const next = ++id;
      const timer = setTimeout(() => { pending.delete(next); reject(new Error(`Timed out: ${method}`)); }, 20000);
      pending.set(next, { resolve, reject, timer, method });
      socket.send(JSON.stringify({ id: next, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }
  const target = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId: target.targetId, flatten: true });
  await send('Runtime.enable', {}, sessionId); await send('Network.enable', {}, sessionId);
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false }, sessionId);
  async function evaluate(expression) {
    const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  }
  async function wait(expression) {
    const until = Date.now() + 12000;
    let lastError;
    while (Date.now() < until) {
      try {
        if (await evaluate(expression)) return;
      } catch (error) {
        lastError = error;
      }
      await pause(60);
    }
    let body = '';
    try { body = await evaluate('document.body.innerText.slice(0,2500)'); } catch { /* The document may still be navigating. */ }
    throw new Error(`Browser condition did not become true: ${expression}\n${body}\nLast evaluation error: ${lastError?.message || '(none)'}\nRuntime errors: ${errors.join('\n')}`);
  }
  async function reloadPage() {
    // Page.reload can acknowledge before the old document is discarded.
    await evaluate(`globalThis.__shioriReloading = true`);
    await send('Page.reload', {}, sessionId);
    const until = Date.now() + 12000;
    while (Date.now() < until) {
      try { if (await evaluate(`typeof globalThis.__shioriReloading === 'undefined'`)) return; }
      catch (error) { if (!/context|navigat/i.test(error.message)) throw error; }
      await pause(50);
    }
    throw new Error('Reload did not replace the previous document.');
  }
  async function verifyStablePickerDraw(skip = false) {
    const samples = await evaluate(`(async () => {
      const button = document.querySelector('#pick-submit');
      const stage = document.querySelector('#pick-stage');
      scrollTo(0, scrollY + button.getBoundingClientRect().top - innerHeight * .65);
      button.focus({ preventScroll: true });
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const read = () => ({ y: scrollY, height: stage.getBoundingClientRect().height, button: button.getBoundingClientRect().top });
      const samples = [read()]; const start = performance.now();
      document.querySelector('#quick-picker').requestSubmit();
      document.querySelector('#pick-skip').focus({ preventScroll: true });
      return new Promise(resolve => {
        const frame = () => {
          samples.push(read());
          if (${skip} && performance.now() - start > 180 && stage.getAttribute('aria-busy') === 'true') document.querySelector('#pick-skip').click();
          if (stage.getAttribute('aria-busy') !== 'true' || performance.now() - start > 3000) {
            requestAnimationFrame(() => { samples.push(read()); resolve(samples); }); return;
          }
          requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      });
    })()`);
    for (const key of ['y', 'height', 'button']) {
      const range = Math.max(...samples.map(sample => sample[key])) - Math.min(...samples.map(sample => sample[key]));
      assert.ok(range <= 1, `Picker ${key} moved ${range}px during ${skip ? 'skipped' : 'natural'} draw`);
    }
    assert.equal(await evaluate(`document.querySelector('#pick-stage').getAttribute('aria-busy')`), 'false');
  }
  async function screenshot(name) {
    await mkdir(join(root, '.artifacts'), { recursive: true });
    const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true }, sessionId);
    await writeFile(join(root, '.artifacts', name + '.png'), Buffer.from(data, 'base64'));
  }
  await send('Page.navigate', { url: origin + '/shiori/' }, sessionId);
  await wait(`document.querySelector('#workspace-status')?.textContent.includes('No account needed')`);
  await wait(`!!navigator.serviceWorker.controller && document.querySelector('#pwa-notice').textContent.includes('Ready for offline')`);
  const appManifest = await send('Page.getAppManifest', {}, sessionId);
  assert.deepEqual(appManifest.errors, [], 'PWA manifest must parse');
  assert.equal(appManifest.url, origin + '/shiori/manifest.webmanifest');
  assert.equal(JSON.parse(appManifest.data).display, 'standalone');
  const installability = await send('Page.getInstallabilityErrors', {}, sessionId);
  assert.deepEqual(installability.installabilityErrors, [], 'PWA must meet browser installation checks');
  await evaluate(`document.querySelector('#pwa-install').click()`);
  await wait(`document.querySelector('#pwa-install-dialog').open`);
  await screenshot('shiori-pwa-install');
  await evaluate(`document.querySelector('#pwa-install-close').click()`);
  await send('Network.setCacheDisabled', { cacheDisabled: true }, sessionId);
  await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 }, sessionId);
  await reloadPage();
  await wait(`!document.querySelector('#home-page').hidden && document.querySelector('#pwa-notice').textContent.includes('offline')`);
  await evaluate(`location.hash = '#/thinking'`);
  await wait(`!!document.querySelector('#methods-title')`);
  await evaluate(`location.hash = '#/thinking/picker'`);
  await wait(`!!document.querySelector('#quick-picker')`);
  await evaluate(`location.hash = '#/learning'`);
  await wait(`!document.querySelector('#app-shell').hidden && !!document.querySelector('#study-tab')`);
  await evaluate(`location.hash = '#/utilities/json'`);
  await wait(`!document.querySelector('[data-tool="json"]').hidden`);
  assert.equal(await evaluate(`(() => { document.querySelector('#json-input').value = '{"offline":true}'; document.querySelector('[data-tool="json"] [data-action="format"]').click(); return document.querySelector('#json-output').value.includes('offline'); })()`), true, 'Utility must execute offline');
  await evaluate(`location.hash = '#/timers/routine'`);
  await wait(`!document.querySelector('#timers-page').hidden`);
  await evaluate(`document.querySelector('#routine-name').value = 'Offline saved routine'; document.querySelector('#routine-save').click()`);
  await wait(`document.querySelector('#routine-save-status').textContent.includes('saved on this device')`);
  await reloadPage();
  await wait(`!document.querySelector('#timers-page').hidden && document.querySelector('#routine-saved option:last-child').textContent === 'Offline saved routine'`);
  await screenshot('shiori-pwa-offline');
  await evaluate(`document.querySelector('#routine-saved').selectedIndex = 1; document.querySelector('#routine-saved').dispatchEvent(new Event('change')); globalThis.confirm = () => true; document.querySelector('#routine-delete').click()`);
  await wait(`document.querySelectorAll('#routine-saved option').length === 1`);
  const cachedPaths = await evaluate(`(async () => { const paths = []; for (const name of await caches.keys()) for (const request of await (await caches.open(name)).keys()) paths.push(new URL(request.url).pathname); return paths; })()`);
  assert.ok(cachedPaths.includes('/shiori/src/modules/thinking/thinking.js'));
  assert.equal(cachedPaths.some(path => /\/(?:api|\.data|server|test)\//.test(path)), false, 'Offline cache must exclude private resources');
  await send('Page.navigate', { url: origin + '/shiori/test-lab/freekick.html' }, sessionId);
  await wait(`document.querySelector('#shoot') && typeof simulate === 'function'`);
  await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }, sessionId);
  await send('Page.navigate', { url: origin + '/shiori/' }, sessionId);
  await wait(`!document.querySelector('#home-page').hidden && document.querySelector('#workspace-status').textContent.includes('No account needed')`);
  assert.equal(await evaluate(`document.querySelector('#home-page').hidden`), false);
  assert.equal(await evaluate(`document.querySelector('#learning-actions').hidden`), false, 'Workspace actions must be available on Home');
  await evaluate(`document.querySelector('#workspace-settings').click()`);
  await wait(`document.querySelector('#settings').open`);
  assert.equal(await evaluate(`document.querySelector('#app-shell').hidden`), true, 'Global settings must not activate Learning');
  await evaluate(`document.querySelector('#pref-appearance').value = 'dark'; document.querySelector('#settings-form').requestSubmit()`);
  await wait(`!document.querySelector('#settings').open && document.documentElement.dataset.theme === 'dark'`);
  await evaluate(`document.querySelector('#workspace-settings').click()`);
  await wait(`document.querySelector('#settings').open`);
  await evaluate(`document.querySelector('#pref-appearance').value = 'light'; document.querySelector('#cancel-settings').click()`);
  assert.equal(await evaluate(`document.documentElement.dataset.theme`), 'dark', 'Cancel must discard the settings draft');
  await evaluate(`document.querySelector('#workspace-settings').click()`);
  await wait(`document.querySelector('#settings').open`);
  await evaluate(`document.querySelector('#pref-appearance').value = 'system'; document.querySelector('#settings-form').requestSubmit()`);
  await wait(`!document.querySelector('#settings').open`);
  assert.equal(await evaluate(`document.querySelectorAll('#home-page .intent-card').length`), 4);
  await screenshot('shiori-home');
  await evaluate(`document.querySelector('#home-page a[href="#/timers"]').click()`);
  await wait(`!document.querySelector('#timers-page').hidden`);
  assert.equal(await evaluate(`document.querySelector('.shiori-nav [data-route="/timers"]').getAttribute('aria-current')`), 'page');
  await screenshot('shiori-timers-focus');
  assert.equal(await evaluate(`getComputedStyle(document.querySelector('#focus-auto')).width`), '18px', 'Timer checkbox must keep its tap target without stretching the label');
  await evaluate(`document.querySelector('#focus-minutes').value = '1'; document.querySelector('#focus-rounds').value = '2'; document.querySelector('#focus-long-every').value = '1'; document.querySelector('#timer-start').click()`);
  await wait(`!document.querySelector('#timer-mini').hidden`);
  await evaluate(`document.querySelector('#timer-skip').click()`);
  assert.equal(await evaluate(`document.querySelector('#timer-phase').textContent`), 'Long break');
  await evaluate(`location.hash = '#/utilities'`);
  await wait(`!document.querySelector('#utilities-page').hidden`);
  assert.equal(await evaluate(`document.querySelector('#timer-mini').hidden`), false, 'Timer must survive navigation');
  await evaluate(`document.querySelector('#timer-mini-toggle').click()`);
  assert.equal(await evaluate(`document.querySelector('#timer-mini-toggle').textContent`), 'Resume');
  await evaluate(`document.querySelector('#timer-mini-link').click()`);
  await wait(`!document.querySelector('#timers-page').hidden`);
  await reloadPage();
  await wait(`!document.querySelector('#timers-page').hidden && document.querySelector('#timer-phase').textContent === 'Long break'`);
  assert.equal(await evaluate(`document.querySelector('#timer-start').textContent`), 'Resume', 'Paused timer must recover on reload');
  await evaluate(`document.querySelector('#timer-immersive').click()`);
  assert.equal(await evaluate(`document.body.classList.contains('timer-immersive')`), true);
  await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
  assert.equal(await evaluate(`document.body.classList.contains('timer-immersive')`), false);
  await evaluate(`location.hash = '#/timers/stopwatch'`);
  await wait(`document.querySelector('[data-timer-mode="stopwatch"]').getAttribute('aria-current') === 'page'`);
  await evaluate(`globalThis.confirm = () => false; document.querySelector('#timer-start').click()`);
  assert.equal(await evaluate(`document.querySelector('#timer-mini-name').textContent`), 'Long break', 'Cancelled replacement must preserve the active timer');
  await evaluate(`globalThis.confirm = () => true; document.querySelector('#timer-start').click()`);
  await pause(250);
  await evaluate(`document.querySelector('#timer-lap').click(); document.querySelector('#timer-pause').click()`);
  assert.equal(await evaluate(`document.querySelectorAll('#timer-lap-list tr').length`), 1);
  await screenshot('shiori-timers-stopwatch');
  await reloadPage();
  await wait(`document.querySelectorAll('#timer-lap-list tr').length === 1 && !document.querySelector('#timers-page').hidden`);
  assert.equal(await evaluate(`document.querySelector('#timer-start').textContent`), 'Resume');
  await evaluate(`globalThis.confirm = () => true; document.querySelector('#timer-reset').click(); location.hash = '#/timers/routine'`);
  await wait(`document.querySelector('[data-timer-mode="routine"]').getAttribute('aria-current') === 'page'`);
  await evaluate(`document.querySelector('#routine-preset').value = 'breathing'; document.querySelector('#routine-preset').dispatchEvent(new Event('change')); document.querySelector('#routine-name').value = 'Browser <routine>'; document.querySelector('#routine-rounds').value = '1'; document.querySelectorAll('[data-step-seconds]').forEach(input => input.value = '1'); document.querySelector('#routine-auto').checked = false`);
  // Hold a real write transaction so the save remains pending during UI interactions.
  await evaluate(`new Promise((resolve, reject) => {
    const open = indexedDB.open('shiori.workspace'); open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result; const tx = db.transaction('workspace', 'readwrite'); let holding = true;
      globalThis.releaseRoutineSave = () => new Promise(done => { holding = false; tx.oncomplete = () => { db.close(); done(); }; });
      const keepAlive = () => { const read = tx.objectStore('workspace').get('current'); read.onsuccess = () => { if (holding) keepAlive(); }; };
      keepAlive(); resolve();
    };
  })`);
  await evaluate(`document.querySelector('#routine-save').click(); document.querySelector('#workspace-backup').click(); location.hash = '#/thinking'`);
  await wait(`location.hash === '#/timers/routine'`);
  assert.equal(await evaluate(`document.querySelector('#workspace-backup-dialog').open`), false, 'A pending routine save must block global dialogs');
  assert.equal(await evaluate(`document.querySelector('#routine-preset').disabled && document.querySelector('#routine-name').disabled && document.querySelector('#routine-add-step').disabled`), true, 'Pending save must lock editor identity and inputs');
  await evaluate(`globalThis.releaseRoutineSave()`);
  await wait(`document.querySelector('#routine-save-status').textContent.includes('saved on this device')`);
  assert.equal(await evaluate(`document.querySelector('#routine-preset').disabled`), false, 'Editor must unlock after save');
  const originalRoutineId = await evaluate(`document.querySelector('#routine-saved').value`);
  await evaluate(`document.querySelector('#routine-preset').value = 'meditation'; document.querySelector('#routine-preset').dispatchEvent(new Event('change')); document.querySelector('#routine-save').click()`);
  await wait(`document.querySelectorAll('#routine-saved option').length === 3 && !document.querySelector('#routine-save').disabled`);
  assert.notEqual(await evaluate(`document.querySelector('#routine-saved').value`), originalRoutineId, 'A new preset must save as a new routine');
  assert.equal(await evaluate(`document.querySelector('#routine-saved option[value="${originalRoutineId}"]').textContent`), 'Browser <routine>');
  await evaluate(`globalThis.confirm = () => true; document.querySelector('#routine-delete').click()`);
  await wait(`document.querySelectorAll('#routine-saved option').length === 2 && !document.querySelector('#routine-save').disabled`);
  await evaluate(`document.querySelector('#routine-saved').value = '${originalRoutineId}'; document.querySelector('#routine-saved').dispatchEvent(new Event('change')); document.querySelector('#routine-load').click()`);
  assert.equal(await evaluate(`document.querySelector('#routine-saved option:last-child').textContent`), 'Browser <routine>', 'Saved names must be rendered as text');
  assert.equal(await evaluate(`(async () => { const { createWorkspaceRepository } = await import('./src/shared/storage/workspace-repository.js'); const repository = createWorkspaceRepository(); try { return (await repository.exportWorkspace()).shared.routines.length; } finally { await repository.close(); } })()`), 1);
  await evaluate(`document.querySelector('#timer-start').click()`);
  await wait(`document.querySelector('#timer-start').textContent === 'Start next phase'`);
  assert.equal(await evaluate(`document.querySelector('#timer-phase').textContent`), 'Exhale');
  assert.equal(await evaluate(`document.querySelector('#timer-breath').hidden`), false);
  await screenshot('shiori-timers-breathing');
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }, { name: 'prefers-reduced-motion', value: 'reduce' }] }, sessionId);
  await wait(`document.documentElement.dataset.theme === 'dark'`);
  assert.equal(await evaluate(`getComputedStyle(document.querySelector('#timer-breath-orb')).transform`), 'none', 'Breathing cues must honor reduced motion');
  await screenshot('shiori-timers-dark');
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }, { name: 'prefers-reduced-motion', value: 'no-preference' }] }, sessionId);
  await evaluate(`document.querySelector('#timer-start').click()`);
  await wait(`document.querySelector('#timer-phase').textContent === 'Nicely done.'`);
  await reloadPage();
  await wait(`!document.querySelector('#timers-page').hidden && document.querySelector('#routine-saved option:last-child').textContent === 'Browser <routine>'`);
  await evaluate(`document.querySelector('#routine-saved').selectedIndex = 1; document.querySelector('#routine-saved').dispatchEvent(new Event('change')); document.querySelector('#routine-load').click()`);
  assert.equal(await evaluate(`document.querySelector('#routine-name').value`), 'Browser <routine>');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }, sessionId);
  assert.equal(await evaluate(`document.documentElement.scrollWidth <= innerWidth`), true, 'Mobile routines overflow');
  await screenshot('shiori-timers-mobile');
  await evaluate(`globalThis.confirm = () => true; document.querySelector('#timer-reset').click(); document.querySelector('#routine-delete').click()`);
  await wait(`document.querySelectorAll('#routine-saved option').length === 1`);
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false }, sessionId);
  await evaluate(`location.hash = '#/'`);
  await wait(`!document.querySelector('#home-page').hidden`);
  await evaluate(`document.querySelector('#home-page a[href="#/thinking/picker"]').click()`);
  await wait(`!!document.querySelector('#quick-picker')`);
  assert.equal(await evaluate(`document.querySelector('#thinking-title').textContent`), 'Quick Pick');
  assert.equal(await evaluate(`document.querySelector('.shiori-nav [data-route="/thinking"]').getAttribute('aria-current')`), 'page');
  await evaluate(`document.querySelector('.quick-back').click()`);
  await wait(`!!document.querySelector('#methods-title')`);
  await evaluate(`location.hash = '#/'`);
  await wait(`!document.querySelector('#home-page').hidden`);
  await evaluate(`document.querySelector('#home-page a[href="#/thinking"]').click()`);
  await wait(`!!document.querySelector('#methods-title')`);
  await evaluate(`location.hash = '#/'`);
  await wait(`!document.querySelector('#home-page').hidden`);
  await evaluate(`document.querySelector('.intent-card a[href="#/utilities"]').click()`);
  await wait(`!document.querySelector('#utilities-page').hidden`);
  assert.equal(await evaluate(`document.querySelector('.shiori-nav [data-route="/utilities"]').getAttribute('aria-current')`), 'page');
  assert.equal(await evaluate(`document.querySelectorAll('[data-tool]:not([hidden])').length`), 0);
  await screenshot('shiori-utilities-index');
  await evaluate(`(() => { const search = document.querySelector('#utility-search'); search.value = 'json pretty'; search.dispatchEvent(new Event('input')); })()`);
  assert.equal(await evaluate(`document.querySelectorAll('[data-tool-link]:not([hidden])').length`), 1);
  await evaluate(`document.querySelector('[data-tool-link="json"]').click()`);
  await wait(`!document.querySelector('[data-tool="json"]').hidden`);
  assert.equal(await evaluate(`document.querySelectorAll('[data-tool]:not([hidden])').length`), 1);
  await evaluate(`document.querySelector('#json-input').value = '{"remember":true}'`);
  await evaluate(`location.hash = '#/utilities/web-codec'`);
  await wait(`!document.querySelector('[data-tool="web-codec"]').hidden`);
  assert.equal(await evaluate(`(() => {
    const panel = document.querySelector('[data-tool="web-codec"]');
    panel.querySelector('select').value = 'html';
    panel.querySelector('textarea').value = '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &copy; &#x1F331;';
    panel.querySelector('[data-action="decode"]').click();
    return document.querySelector('#web-codec-output').value;
  })()`), '<script>alert("x")</script> © 🌱');
  assert.equal(await evaluate(`!!document.querySelector('#utilities-page script')`), false);
  await evaluate(`location.hash = '#/utilities/base64'`);
  await wait(`!document.querySelector('[data-tool="base64"]').hidden`);
  await evaluate(`(() => {
    const panel = document.querySelector('[data-tool="base64"]');
    document.querySelector('#base64-input').value = '栞 café 🌱';
    panel.querySelector('[data-action="encode"]').click();
    panel.querySelector('[data-action="use"]').click();
    panel.querySelector('[data-action="decode"]').click();
  })()`);
  assert.equal(await evaluate(`document.querySelector('#base64-output').value`), '栞 café 🌱');
  await evaluate(`document.querySelector('#base64-input').value = '%bad'; document.querySelector('[data-tool="base64"] [data-action="decode"]').click()`);
  assert.match(await evaluate(`document.querySelector('[data-tool="base64"] [role="alert"]').textContent`), /valid Base64/);
  assert.equal(await evaluate(`document.querySelector('#base64-output').value`), '');
  await evaluate(`location.hash = '#/utilities/json'`);
  await wait(`!document.querySelector('[data-tool="json"]').hidden`);
  assert.equal(await evaluate(`document.querySelector('#json-input').value`), '{"remember":true}', 'Switching tools must retain text in memory');
  await evaluate(`document.querySelector('#json-input').value = '{"id":900719925474099312345,"x":[true,null]}'; document.querySelector('[data-tool="json"] [data-action="format"]').click()`);
  assert.match(await evaluate(`document.querySelector('#json-output').value`), /900719925474099312345/);
  await evaluate(`document.querySelector('#json-input').value = '{"x":}'; document.querySelector('[data-tool="json"] [data-action="validate"]').click()`);
  assert.match(await evaluate(`document.querySelector('[data-tool="json"] [role="alert"]').textContent`), /line 1, column/);
  assert.equal(await evaluate(`document.querySelector('#json-output').value`), '');
  await evaluate(`location.hash = '#/utilities/markup'`);
  await wait(`!document.querySelector('[data-tool="markup"]').hidden`);
  const markupChecks = await evaluate(`(() => {
    const input = document.querySelector('#markup-input');
    const output = document.querySelector('#markup-output');
    const button = document.querySelector('[data-tool="markup"] [data-action="beautify"]');
    input.value = '<root><item id="1">Hello &amp; goodbye</item><empty /></root>'; button.click();
    const formatted = output.value;
    input.value = '<root><item></root>'; button.click();
    const invalid = document.querySelector('[data-tool="markup"] [role="alert"]').textContent;
    const cleared = output.value === '';
    input.value = '<root xml:space="preserve">  <item> A </item> </root>'; button.click();
    const preserved = output.value === input.value;
    input.value = '<根><子>字</子></根>'; button.click();
    const unicode = output.value === '<根>\\n  <子>字</子>\\n</根>';
    input.value = '<root><item><![CDATA[a < b]]></item><item>hello <b>world</b>!</item></root>'; button.click();
    const mixed = output.value.includes('hello <b>world</b>!') && output.value.includes('<![CDATA[a < b]]>');
    document.querySelector('#markup-format').value = 'html';
    globalThis.markupExecuted = false;
    input.value = '<div><script>globalThis.markupExecuted=true</script><img src="https://example.invalid/never-load" onerror="globalThis.markupExecuted=true"><p>Hello <b>world</b>!</p></div>'; button.click();
    return { formatted, invalid, cleared, preserved, unicode, mixed, inert: !globalThis.markupExecuted, html: output.value };
  })()`);
  assert.match(markupChecks.formatted, /\n  <item/);
  assert.match(markupChecks.invalid, /Invalid XML/);
  assert.equal(markupChecks.cleared && markupChecks.preserved && markupChecks.unicode && markupChecks.mixed && markupChecks.inert, true);
  assert.match(markupChecks.html, /<p>Hello <b>world<\/b>!<\/p>/);
  await screenshot('shiori-markup-desktop');
  assert.equal(requests.some(url => url.includes('example.invalid')), false, 'Beautifying markup must not load payload resources');
  await evaluate(`location.hash = '#/utilities/timestamp'`);
  await wait(`!document.querySelector('[data-tool="timestamp"]').hidden`);
  await evaluate(`document.querySelector('#timestamp-input').value = '0'; document.querySelector('[data-action="to-date"]').click()`);
  assert.match(await evaluate(`document.querySelector('#timestamp-output').value`), /1970-01-01T00:00:00.000Z/);
  await evaluate(`document.querySelector('#timestamp-date').value = '2024-02-29T12:34:56.123'; document.querySelector('[data-action="to-timestamp"]').click()`);
  assert.equal(await evaluate(`document.querySelector('#timestamp-input').value`), '1709210096.123');
  await evaluate(`document.querySelector('[data-action="now"]').click()`);
  assert.equal(await evaluate(`Math.abs(Number(document.querySelector('#timestamp-input').value) * 1000 - Date.now()) < 5000`), true);
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }, sessionId);
  assert.equal(await evaluate(`document.documentElement.scrollWidth <= innerWidth`), true, 'Mobile utilities overflow');
  await screenshot('shiori-utilities-mobile');
  await evaluate(`(() => { const switcher = document.querySelector('#utility-switcher'); switcher.value = 'markup'; switcher.dispatchEvent(new Event('change')); })()`);
  await wait(`location.hash === '#/utilities/markup' && !document.querySelector('[data-tool="markup"]').hidden`);
  assert.equal(await evaluate(`document.documentElement.scrollWidth <= innerWidth`), true, 'Mobile markup tool overflows');
  await screenshot('shiori-markup-mobile');
  await evaluate(`document.querySelector('.utility-toolbar > a').click()`);
  await wait(`location.hash === '#/utilities' && document.querySelector('#utility-workspace').hidden`);
  assert.equal(await evaluate(`document.documentElement.scrollWidth <= innerWidth`), true, 'Mobile tool index overflows');
  await evaluate(`(() => { const search = document.querySelector('#utility-search'); search.value = 'nonexistent'; search.dispatchEvent(new Event('input')); })()`);
  assert.match(await evaluate(`document.querySelector('#utility-search-status').textContent`), /No tools found/);
  await evaluate(`(() => { const search = document.querySelector('#utility-search'); search.value = ''; search.dispatchEvent(new Event('input')); })()`);
  await screenshot('shiori-utilities-index-mobile');
  await evaluate(`document.querySelector('[data-tool-link="markup"]').click()`);
  await wait(`location.hash === '#/utilities/markup' && !document.querySelector('[data-tool="markup"]').hidden`);
  await reloadPage();
  await wait(`!document.querySelector('#utilities-page')?.hidden && !!document.querySelector('#base64-input')`);
  assert.equal(await evaluate(`document.querySelector('#base64-input').value`), '', 'Utility text must not persist across reloads');
  assert.equal(await evaluate(`document.querySelector('[data-tool="markup"]').hidden`), false, 'Tool deep link must survive reload');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false }, sessionId);
  // Thinking begins with method selection, then a versioned worksheet with local autosave.
  await evaluate(`document.querySelector('a[href="#/thinking"]').click()`);
  await wait(`document.querySelector('#methods-title')?.textContent === 'Choose a framework'`);
  assert.equal(await evaluate(`document.querySelector('#learning-actions').hidden`), false);
  await screenshot('shiori-thinking-methods');
  await evaluate(`document.querySelector('a[href="#/thinking/method/option-comparison"]').click()`);
  await wait(`document.querySelector('[data-action="start"]')?.textContent === 'Create comparison board'`);
  await evaluate(`document.querySelector('[data-action="start"]').click()`);
  await wait(`!!document.querySelector('.comparison-board')`);
  const comparisonRoute = await evaluate(`location.hash`);
  assert.equal(await evaluate(`document.querySelectorAll('[data-comparison-option]').length`), 2);
  await evaluate(`(() => {
    const options = document.querySelectorAll('[data-comparison-option]');
    const set = (input, text) => { input.value = text; input.dispatchEvent(new Event('input', { bubbles: true })); };
    set(document.querySelector('#decision-title'), 'Which role fits my priorities?');
    set(document.querySelector('#comparison-context'), 'Balance growth, flexibility and time with family.');
    set(options[0].querySelector('input'), 'Stay in my current role');
    set(options[0].querySelector('[data-comparison-field="benefits"]'), 'A supportive team and a familiar routine.');
    set(options[0].querySelector('[data-comparison-field="drawbacks"]'), 'Less room to develop new skills.');
    set(options[0].querySelector('[data-comparison-field="uncertainties"]'), 'Is a broader project coming soon?');
    set(options[0].querySelector('[data-comparison-field="people"]'), 'My team and family.');
    set(options[1].querySelector('input'), 'Explore a new role');
    set(options[1].querySelector('[data-comparison-field="benefits"]'), 'New skills and a different perspective.');
    set(options[1].querySelector('[data-comparison-field="drawbacks"]'), 'Time and energy to settle in.');
    set(options[1].querySelector('[data-comparison-field="uncertainties"]'), 'What will the new manager be like?');
    set(options[1].querySelector('[data-comparison-field="people"]'), 'My current team, future colleagues and family.');
    document.querySelector('[data-action="comparison-add"]').click();
  })()`);
  await wait(`document.querySelectorAll('[data-comparison-option]').length === 3 && document.querySelector('#decision-save-status').dataset.saveState === 'saved'`);
  await evaluate(`(() => { const third = document.querySelectorAll('[data-comparison-option]')[2]; const input = third.querySelector('input'); input.value = 'Contract work'; input.dispatchEvent(new Event('input', { bubbles: true })); third.querySelector('[data-action="comparison-prefer"]').click(); })()`);
  await wait(`document.querySelectorAll('[data-comparison-option]')[2].dataset.preferred === 'true' && document.querySelector('#decision-save-status').dataset.saveState === 'saved'`);
  await evaluate(`globalThis.confirm = () => false; document.querySelectorAll('[data-action="comparison-remove"]')[2].click()`);
  assert.equal(await evaluate(`document.querySelectorAll('[data-comparison-option]').length`), 3, 'Cancel must preserve option notes');
  await evaluate(`globalThis.confirm = () => true; document.querySelectorAll('[data-action="comparison-remove"]')[2].click()`);
  await wait(`document.querySelectorAll('[data-comparison-option]').length === 2 && document.querySelector('#decision-save-status').dataset.saveState === 'saved'`);
  assert.equal(await evaluate(`document.querySelectorAll('[data-preferred="true"]').length`), 0, 'Removed preference must clear');
  for (let count = 3; count <= 6; count++) {
    await evaluate(`document.querySelector('[data-action="comparison-add"]').click()`);
    await wait(`document.querySelectorAll('[data-comparison-option]').length === ${count} && document.querySelector('#decision-save-status').dataset.saveState === 'saved'`);
  }
  assert.equal(await evaluate(`document.querySelector('[data-action="comparison-add"]').disabled`), true);
  for (let count = 5; count >= 2; count--) {
    await evaluate(`document.querySelectorAll('[data-action="comparison-remove"]')[${count}].click()`);
    await wait(`document.querySelectorAll('[data-comparison-option]').length === ${count} && document.querySelector('#decision-save-status').dataset.saveState === 'saved'`);
  }
  await evaluate(`document.querySelector('[data-action="comparison-prefer"]').click()`);
  await wait(`document.querySelector('[data-comparison-option]').dataset.preferred === 'true' && document.querySelector('#decision-save-status').dataset.saveState === 'saved'`);
  await reloadPage();
  await wait(`!!document.querySelector('.comparison-board')`);
  assert.equal(await evaluate(`document.querySelector('[data-comparison-field="benefits"]').value`), 'A supportive team and a familiar routine.');
  assert.equal(await evaluate(`document.querySelector('[data-action="comparison-prefer"]').getAttribute('aria-pressed')`), 'true');
  await screenshot('shiori-comparison-desktop');
  await evaluate(`document.documentElement.dataset.theme = 'dark'`);
  await screenshot('shiori-comparison-dark');
  await evaluate(`document.documentElement.dataset.theme = 'light'`);
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }, sessionId);
  assert.equal(await evaluate(`document.documentElement.scrollWidth <= innerWidth`), true, 'Comparison board overflows the page');
  assert.equal(await evaluate(`document.querySelector('.comparison-columns').scrollWidth > document.querySelector('.comparison-columns').clientWidth`), true, 'Options must scroll within their region');
  await screenshot('shiori-comparison-mobile');
  await evaluate(`document.querySelector('[data-action="complete"]').click()`);
  await wait(`document.querySelector('#decision-state').textContent === 'Completed'`);
  await evaluate(`(() => { const input = document.querySelector('[data-comparison-field="drawbacks"]'); input.value = 'Edited after completion'; input.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  assert.equal(await evaluate(`document.querySelector('#decision-state').textContent`), 'Draft');
  await evaluate(`location.hash = '#/thinking'`);
  await wait(`!!document.querySelector('#methods-title')`);
  const comparisonId = comparisonRoute.split('/').at(-1);
  assert.equal(await evaluate(`document.querySelector('[data-entry-id="${comparisonId}"]').dataset.entryKind`), 'comparison');
  await evaluate(`globalThis.confirm = () => true; document.querySelector('[data-entry-id="${comparisonId}"]').click()`);
  await wait(`!document.querySelector('[data-entry-id="${comparisonId}"]')`);
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false }, sessionId);
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] }, sessionId);
  await evaluate(`document.querySelector('#thinking-page a[href="#/thinking/picker"]').click()`);
  await wait(`!!document.querySelector('#quick-picker')`);
  assert.equal(await evaluate(`document.querySelector('#pick-submit').disabled`), true);
  assert.equal(await evaluate(`document.querySelector('#pick-idle').hidden`), false, 'Show a welcoming draw card before the first pick');
  await evaluate(`document.querySelector('[data-pick="break"]').click()`);
  assert.equal(await evaluate(`document.querySelectorAll('[data-option]').length`), 4);
  await evaluate(`document.querySelector('[data-pick="start"]').click()`);
  assert.equal(await evaluate(`document.querySelectorAll('[data-option]').length`), 4);
  await verifyStablePickerDraw();
  await evaluate(`(() => {
    const question = document.querySelector('#pick-question'); question.value = 'picker-sentinel-private'; question.dispatchEvent(new Event('input', { bubbles: true }));
    const options = document.querySelector('#pick-options'); options.value = 'First\\nSecond\\nThird\\nFIRST\\n'; options.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelectorAll('[data-option]')[2].click();
    document.querySelector('#quick-picker').requestSubmit();
  })()`);
  assert.equal(await evaluate(`document.querySelector('#pick-skip').hidden`), false, await evaluate(`JSON.stringify({ motion: matchMedia('(prefers-reduced-motion: reduce)').matches, error: document.querySelector('#pick-error').textContent, busy: document.querySelector('#pick-stage').getAttribute('aria-busy') })`));
  assert.equal(await evaluate(`document.querySelector('#pick-submit').disabled`), true, 'Do not allow concurrent draws');
  await screenshot('shiori-quick-picker-shuffling');
  await evaluate(`document.querySelector('#pick-skip').click()`);
  assert.match(await evaluate(`document.querySelector('#pick-result-label').textContent`), /^(First|Second)$/);
  assert.match(await evaluate(`document.querySelector('#pick-count').textContent`), /2 of 3/);
  assert.equal(await evaluate(`document.querySelector('#pick-odds').textContent`), '1 in 2 chance each');
  assert.equal(await evaluate(`document.querySelector('#pick-idle').hidden`), true);
  await verifyStablePickerDraw();
  assert.equal(await evaluate(`document.activeElement.id`), 'pick-submit', 'Keep keyboard focus on an available control after the skip button disappears');
  assert.equal(await evaluate(`document.querySelector('#pick-round').textContent`), 'Pick 2');
  // Leaving during a draw cancels its presentation and does not add a later pick.
  await evaluate(`document.querySelector('#quick-picker').requestSubmit(); location.hash = '#/thinking'`);
  await wait(`!!document.querySelector('#methods-title')`);
  await evaluate(`location.hash = '#/thinking/picker'`);
  await wait(`!!document.querySelector('#quick-picker')`);
  assert.equal(await evaluate(`document.querySelector('#pick-round').textContent`), 'Pick 2');
  await evaluate(`(() => { const reflection = document.querySelector('#pick-reflection'); reflection.value = 'I feel relieved.'; reflection.dispatchEvent(new Event('input', { bubbles: true })); location.hash = '#/thinking'; })()`);
  await wait(`!!document.querySelector('#methods-title')`);
  await evaluate(`location.hash = '#/thinking/picker'`);
  await wait(`!!document.querySelector('#quick-picker')`);
  assert.equal(await evaluate(`document.querySelector('#pick-reflection').value`), 'I feel relieved.');
  assert.equal(await evaluate(`document.querySelector('#pick-round').textContent`), 'Pick 2', 'Pick count should survive navigation in this session');
  assert.equal(await evaluate(`(async () => { const { createWorkspaceRepository } = await import('./src/shared/storage/workspace-repository.js'); const repo = createWorkspaceRepository(); try { return JSON.stringify(await repo.exportWorkspace()).includes('picker-sentinel-private'); } finally { await repo.close(); } })()`), false, 'Picker content must not enter backups');
  await screenshot('shiori-quick-picker-desktop');
  await evaluate(`document.documentElement.dataset.theme = 'dark'`);
  await screenshot('shiori-quick-picker-dark');
  await evaluate(`document.documentElement.dataset.theme = 'light'`);
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }, sessionId);
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }, sessionId);
  await wait(`document.querySelector('#pick-animate').checked === false`);
  assert.equal(await evaluate(`document.querySelector('#pick-animate').checked`), false);
  assert.match(await evaluate(`document.querySelector('#pick-motion-status').textContent`), /device requests reduced motion/);
  // Explicit user opt-in must work even when the device requests reduced motion.
  await evaluate(`document.querySelector('#pick-animate').click(); document.querySelector('#quick-picker').requestSubmit()`);
  assert.equal(await evaluate(`document.querySelector('#pick-skip').hidden`), false);
  assert.equal(await evaluate(`document.querySelector('#pick-stage').getAttribute('aria-busy')`), 'true');
  assert.ok(await evaluate(`document.querySelectorAll('.quick-card-stack span')[0].getAnimations().length > 0`));
  await screenshot('shiori-quick-picker-motion-override');
  await evaluate(`document.querySelector('#pick-skip').click()`);
  await verifyStablePickerDraw();
  await verifyStablePickerDraw(true);
  await evaluate(`document.querySelector('#pick-animate').click()`);
  assert.equal(await evaluate(`document.querySelector('#pick-animate').checked`), false);
  await evaluate(`document.querySelector('#quick-picker').requestSubmit()`);
  assert.equal(await evaluate(`document.querySelector('#pick-result').getAnimations().length`), 0);
  assert.equal(await evaluate(`document.documentElement.scrollWidth <= innerWidth`), true, 'Mobile picker overflows');
  await screenshot('shiori-quick-picker-mobile');
  await evaluate(`document.querySelector('[data-pick="edit"]').click()`);
  assert.equal(await evaluate(`document.activeElement.id`), 'pick-options');
  await evaluate(`(() => { const input = document.querySelector('#pick-options'); input.value = '<img src=x onerror=alert(1)>\\nOther'; input.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#quick-picker').requestSubmit(); })()`);
  assert.equal(await evaluate(`document.querySelector('#quick-picker img') === null`), true, 'Options must be rendered as text');
  await evaluate(`document.querySelector('[data-pick="preset"]').click()`);
  assert.equal(await evaluate(`document.querySelectorAll('[data-option]').length`), 2);
  await evaluate(`document.querySelector('#quick-picker').requestSubmit()`);
  assert.match(await evaluate(`document.querySelector('#pick-result-label').textContent`), /^(Heads|Tails)$/);
  await evaluate(`document.querySelector('[data-pick="clear"]').click()`);
  assert.equal(await evaluate(`document.querySelector('#pick-question').value === '' && document.querySelector('#pick-options').value === '' && document.querySelector('#pick-result').hidden`), true);
  await evaluate(`(() => { const options = document.querySelector('#pick-options'); options.value = 'same\\nSAME'; options.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  assert.equal(await evaluate(`document.querySelector('#pick-submit').disabled`), true);
  await reloadPage();
  await wait(`!!document.querySelector('#quick-picker')`);
  assert.equal(await evaluate(`document.querySelector('#pick-options').value`), '');
  await send('Emulation.setEmulatedMedia', { features: [] }, sessionId);
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false }, sessionId);
  await evaluate(`location.hash = '#/thinking'`);
  await wait(`!!document.querySelector('#methods-title')`);
  await evaluate(`document.querySelector('.method-card a').click()`);
  await wait(`!!document.querySelector('[data-action="start"]')`);
  assert.equal(await evaluate(`document.querySelectorAll('.method-preview li').length`), 8);
  await evaluate(`document.querySelector('[data-action="start"]').click()`);
  await wait(`!!document.querySelector('#decision-answer')`);
  assert.equal(await evaluate(`document.querySelector('#thinking-trail [aria-current="step"]').dataset.step`), '0');
  await evaluate(`(() => { const input = document.querySelector('#decision-answer'); input.focus(); input.value = 'Trail note'; input.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  assert.equal(await evaluate(`document.activeElement.id`), 'decision-answer', 'Trail updates must not steal input focus');
  assert.match(await evaluate(`document.querySelector('#trail-progress').textContent`), /1 of 8/);
  await evaluate(`(() => { const input = document.querySelector('#decision-answer'); input.value = ''; input.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  assert.match(await evaluate(`document.querySelector('#trail-progress').textContent`), /0 of 8/);
  // Global backup must flush a pending worksheet before export/restore.
  await evaluate(`(() => { const node = document.querySelector('#decision-answer'); node.value = 'Global backup draft'; node.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#workspace-backup').click(); })()`);
  await wait(`document.querySelector('#workspace-backup-dialog').open`);
  assert.equal(await evaluate(`(async () => { const { createWorkspaceRepository } = await import('./src/shared/storage/workspace-repository.js'); const repo = createWorkspaceRepository(); try { return Object.values((await repo.decisions())[0].answers).includes('Global backup draft'); } finally { await repo.close(); } })()`), true);
  await evaluate(`(async () => {
    const { createWorkspaceRepository } = await import('./src/shared/storage/workspace-repository.js');
    const { exportBackup } = await import('./src/shared/storage/backup.js');
    const repo = createWorkspaceRepository();
    const workspace = await repo.exportWorkspace(); workspace.shared.worksheets = [];
    const transfer = new DataTransfer(); transfer.items.add(new File([exportBackup(workspace).text], 'workspace.json', { type: 'application/json' }));
    const input = document.querySelector('#restore-workspace-file'); input.files = transfer.files; input.dispatchEvent(new Event('change'));
    await repo.close();
  })()`);
  await wait(`!document.querySelector('#restore-workspace').disabled`);
  await evaluate(`globalThis.confirm = () => true; document.querySelector('#restore-workspace').click()`);
  await wait(`location.hash === '#/thinking' && !!document.querySelector('[data-action="start"]') === false && !!document.querySelector('#methods-title')`);
  assert.equal(await evaluate(`document.querySelector('.decision-list') === null`), true, 'Restore must remove the old worksheet view');
  await evaluate(`document.querySelector('.method-card a').click()`);
  await wait(`!!document.querySelector('[data-action="start"]')`);
  await evaluate(`document.querySelector('[data-action="start"]').click()`);
  await wait(`!!document.querySelector('#decision-answer')`);
  const decisionRoute = await evaluate(`location.hash`);
  await evaluate(`(() => {
    const title = document.querySelector('#decision-title'); title.value = 'Should I change roles?'; title.dispatchEvent(new Event('input', { bubbles: true }));
    const notes = document.querySelector('#decision-answer'); notes.value = 'I have two weeks to reflect.'; notes.dispatchEvent(new Event('input', { bubbles: true }));
    location.hash = '#/';
  })()`);
  await wait(`!document.querySelector('#home-page').hidden`);
  await evaluate(`location.hash = '#/thinking'`);
  await wait(`document.querySelector('.decision-list')?.textContent.includes('Should I change roles?')`);
  await evaluate(`document.querySelector('.decision-list a').click()`);
  await wait(`document.querySelector('#decision-answer')?.value === 'I have two weeks to reflect.'`);
  await reloadPage();
  await wait(`document.querySelector('#decision-answer')?.value === 'I have two weeks to reflect.'`);
  await screenshot('shiori-thinking-worksheet');
  await evaluate(`document.querySelector('#thinking-page [data-step="8"]').click()`);
  await wait(`!!document.querySelector('#decision-choice')`);
  assert.equal(await evaluate(`document.querySelectorAll('[data-canvas-step]').length`), 8);
  assert.match(await evaluate(`document.querySelector('[data-canvas-step="0"] .canvas-note').textContent`), /I have two weeks/);
  await screenshot('shiori-decision-canvas-desktop');
  await evaluate(`document.documentElement.dataset.theme = 'dark'`);
  await screenshot('shiori-decision-canvas-dark');
  await evaluate(`document.documentElement.dataset.theme = 'light'; document.querySelector('[data-canvas-step="0"] button').click()`);
  await wait(`!!document.querySelector('#decision-answer')`);
  assert.equal(await evaluate(`document.querySelector('#decision-answer').value`), 'I have two weeks to reflect.');
  await evaluate(`document.querySelector('#thinking-trail [data-step="8"]').click()`);
  await wait(`!!document.querySelector('#decision-choice')`);
  await evaluate(`(() => { const node = document.querySelector('#decision-choice'); node.value = 'Discuss the role with the team.'; node.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('[data-action="complete"]').click(); })()`);
  await wait(`document.querySelector('[data-action="complete"]')?.textContent === 'Completed'`);
  await evaluate(`(() => { const node = document.querySelector('#decision-next'); node.value = 'Arrange a conversation tomorrow.'; node.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await wait(`document.querySelector('[data-action="complete"]')?.textContent === 'Mark complete' && !document.querySelector('[data-action="complete"]').disabled`);
  await evaluate(`document.querySelector('[data-action="complete"]').click()`);
  await wait(`document.querySelector('[data-action="complete"]')?.textContent === 'Completed'`);
  await evaluate(`location.hash = '#/thinking'`);
  await wait(`document.querySelector('.decision-badge:not(.entry-kind)')?.textContent === 'Completed'`);
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }, sessionId);
  await evaluate(`location.hash = ${JSON.stringify(decisionRoute)}`);
  await wait(`!!document.querySelector('#decision-choice')`);
  await screenshot('shiori-thinking-mobile');
  assert.equal(await evaluate(`document.documentElement.scrollWidth <= innerWidth`), true, 'Mobile decision review overflows');
  await evaluate(`location.hash = '#/thinking'`);
  await wait(`!!document.querySelector('a[href="#/thinking/method/authenticity-growth"]')`);
  await evaluate(`document.querySelector('a[href="#/thinking/method/authenticity-growth"]').click()`);
  await wait(`document.querySelector('[data-action="start"]')?.textContent === 'Start a reflection'`);
  assert.equal(await evaluate(`document.querySelectorAll('.method-preview li').length`), 3);
  assert.match(await evaluate(`document.querySelector('.framework-source').textContent`), /Herminia Ibarra/);
  await evaluate(`document.querySelector('[data-action="start"]').click()`);
  await wait(`document.querySelector('#decision-title')?.closest('label').textContent.includes('reflect on')`);
  const reflectionRoute = await evaluate(`location.hash`);
  await evaluate(`(() => { const title = document.querySelector('#decision-title'); title.value = 'Growing into a new role'; title.dispatchEvent(new Event('input', { bubbles: true })); const notes = document.querySelector('#decision-answer'); notes.value = 'My identity can grow with experience.'; notes.dispatchEvent(new Event('input', { bubbles: true })); location.hash = '#/thinking'; })()`);
  await wait(`document.querySelector('.decision-list')?.textContent.includes('Growing into a new role')`);
  assert.match(await evaluate(`document.querySelector('.decision-list').textContent`), /Reflection/);
  await evaluate(`location.hash = ${JSON.stringify(reflectionRoute)}`);
  await wait(`document.querySelector('#decision-answer')?.value === 'My identity can grow with experience.'`);
  await reloadPage();
  await wait(`document.querySelector('#decision-answer')?.value === 'My identity can grow with experience.'`);
  await evaluate(`document.querySelector('#thinking-page [data-step="3"]').click()`);
  await wait(`document.querySelector('#decision-choice')?.closest('label').textContent.includes('Your insight')`);
  assert.equal(await evaluate(`document.querySelectorAll('[data-canvas-step]').length`), 3);
  assert.match(await evaluate(`document.querySelector('#canvas-title').textContent`), /reflection/);
  assert.match(await evaluate(`document.querySelector('#decision-next').closest('label').textContent`), /One small experiment/);
  await evaluate(`(() => { const insight = document.querySelector('#decision-choice'); insight.value = 'I can keep my values and try a different approach.'; insight.dispatchEvent(new Event('input', { bubbles: true })); const experiment = document.querySelector('#decision-next'); experiment.value = 'Ask for feedback after one meeting.'; experiment.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('[data-action="complete"]').click(); })()`);
  await wait(`document.querySelector('[data-action="complete"]')?.textContent === 'Completed'`);
  assert.equal(await evaluate(`document.querySelector('#learning-actions').hidden`), false);
  assert.equal(await evaluate(`document.documentElement.scrollWidth <= innerWidth`), true, 'Mobile reflection overflows');
  await screenshot('shiori-authenticity-mobile');
  await evaluate(`location.hash = '#/thinking'`);
  await wait(`document.querySelectorAll('[data-action="delete"]').length === 2`);
  await screenshot('shiori-thinking-delete-mobile');
  const reflectionId = reflectionRoute.split('/').at(-1);
  await evaluate(`globalThis.confirm = () => false; document.querySelector('[data-entry-id="${reflectionId}"]').click()`);
  assert.equal(await evaluate(`document.querySelectorAll('[data-action="delete"]').length`), 2, 'Cancel must keep the reflection');
  await evaluate(`globalThis.confirm = message => { globalThis.deletePrompt = message; return true; }; document.querySelector('[data-entry-id="${reflectionId}"]').click()`);
  await wait(`!document.querySelector('[data-entry-id="${reflectionId}"]') && document.querySelectorAll('[data-action="delete"]').length === 1`);
  assert.match(await evaluate(`globalThis.deletePrompt`), /Delete this reflection.*cannot be undone/);
  await evaluate(`document.querySelector('[data-action="delete"]').click()`);
  await wait(`!!document.querySelector('.thinking-empty')`);
  await reloadPage();
  await wait(`!!document.querySelector('.thinking-empty')`);
  assert.equal(await evaluate(`document.querySelectorAll('[data-action="delete"]').length`), 0, 'Deleted entries must remain removed after reload');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false }, sessionId);
  await evaluate(`document.querySelector('a[href="#/learning"]').click()`);
  await wait(`!document.querySelector('#app-shell').hidden && document.querySelector('#sync-status').textContent === 'Saved on this device'`);
  await wait(`!document.querySelector('#learning-actions').hidden`);
  await evaluate(`document.querySelector('#add-sample-decks').click()`);
  await wait(`document.querySelectorAll('[data-deck-id]').length === 8`);
  await evaluate(`document.querySelectorAll('[data-deck-id]')[1].click()`);
  await wait(`document.querySelector('#deck-title').textContent === 'Everyday science' && !document.querySelector('#app-shell').inert`);
  await evaluate(`document.querySelector('#flashcard').click()`);
  await wait(`!!document.querySelector('[data-rating="good"]') && !document.querySelector('#app-shell').inert`);
  for (const [button, dialog, close] of [['workspace-backup', 'workspace-backup-dialog', 'close-workspace-backup'], ['pwa-install', 'pwa-install-dialog', 'pwa-install-close']]) {
    await evaluate(`document.querySelector('#${button}').click()`);
    await wait(`document.querySelector('#${dialog}').open`);
    const beforeModal = await evaluate(`document.querySelector('#progress').value`);
    await evaluate(`(() => { const dialog = document.querySelector('#${dialog}'); for (const key of ['1', '2', '3', ' ']) dialog.dispatchEvent(new KeyboardEvent('keydown', { key, code: key === ' ' ? 'Space' : 'Digit' + key, bubbles: true })); })()`);
    await pause(100);
    assert.equal(await evaluate(`document.querySelector('#progress').value`), beforeModal, 'Modal shortcuts must not rate the underlying card');
    assert.equal(await evaluate(`!!document.querySelector('[data-rating="good"]')`), true, 'Modal shortcuts must not flip the underlying card');
    await evaluate(`document.querySelector('#${close}').click()`);
  }
  await evaluate(`document.querySelector('[data-rating="good"]').click()`);
  await wait(`document.querySelector('#progress').value === 1 && !document.querySelector('#app-shell').inert`);
  await screenshot('shiori-learning');
  await evaluate(`location.hash = '#/'`);
  await wait(`!document.querySelector('#home-page').hidden`);
  await evaluate(`location.hash = '#/learning'`);
  await wait(`!document.querySelector('#app-shell').hidden && document.querySelector('#progress').value === 1 && !document.querySelector('#app-shell').inert`);
  await evaluate(`document.querySelector('#add-card').click(); location.hash = '#/'`);
  await wait(`location.hash === '#/learning' && document.querySelector('#editor').open`);
  await evaluate(`document.querySelector('#editor').close(); location.hash = '#/lab'`);
  await wait(`!document.querySelector('#lab-page').hidden`);
  assert.equal(await evaluate(`document.querySelector('#learning-actions').hidden`), false, 'Workspace actions must be available in Test Lab');
  await evaluate(`location.hash = '#/lab/freekick'`);
  await wait(`document.querySelector('#freekick-frame').getAttribute('src')?.endsWith('/shiori/test-lab/freekick.html')`);
  assert.equal(await evaluate(`document.querySelector('#learning-actions').hidden`), false, 'Workspace actions must be available in Free Kick');
  await evaluate(`location.hash = '#/learning'`);
  await wait(`!document.querySelector('#app-shell').hidden`);
  assert.equal(await evaluate(`document.querySelector('#freekick-frame').hasAttribute('src')`), false);
  await reloadPage();
  await wait(`!document.querySelector('#app-shell')?.hidden && document.querySelector('#progress')?.value === 1`);
  await evaluate(`document.querySelector('#open-statistics').click()`);
  await wait(`document.querySelector('#statistics').open && document.querySelector('#stats-history').textContent.includes('Why does the sky appear blue?')`);
  await evaluate(`document.querySelector('#statistics').close(); document.querySelector('#workspace-backup').click()`);
  await evaluate(`(async () => {
    const { createWorkspaceRepository } = await import('./src/shared/storage/workspace-repository.js');
    const { exportBackup } = await import('./src/shared/storage/backup.js');
    const repo = createWorkspaceRepository();
    const file = exportBackup(await repo.exportWorkspace());
    const transfer = new DataTransfer(); transfer.items.add(new File([file.text], 'workspace.json', { type: 'application/json' }));
    const input = document.querySelector('#restore-workspace-file'); input.files = transfer.files; input.dispatchEvent(new Event('change'));
    await repo.close();
  })()`);
  await wait(`!document.querySelector('#restore-workspace').disabled && document.querySelector('#workspace-backup-preview').textContent.includes('1 recorded review')`);
  await evaluate(`globalThis.confirm = () => true; document.querySelector('#restore-workspace').click()`);
  await wait(`!document.querySelector('#workspace-backup-dialog').open && document.querySelector('#workspace-status').textContent.includes('restored')`);
  assert.equal(await evaluate(`document.querySelector('#progress').value`), 1, 'Full UI restore lost study position');

  // Exercise real IndexedDB, including rollback after put, independent connections and backup restore.
  const report = await evaluate(`(async () => {
    const { createDatabase } = await import('./src/shared/storage/database.js');
    const { createWorkspaceRepository } = await import('./src/shared/storage/workspace-repository.js');
    const { exportBackup, readBackup } = await import('./src/shared/storage/backup.js');
    const check = (condition, message) => { if (!condition) throw new Error(message); };
    const name = 'shiori-check-' + crypto.randomUUID();
    const firstDb = createDatabase({ name }); const otherDb = createDatabase({ name });
    const first = createWorkspaceRepository({ database: firstDb }); const other = createWorkspaceRepository({ database: otherDb });
    const initial = await first.session(); const stale = await other.session();
    initial.data.decks[0].name = 'IndexedDB persisted';
    const saved = await first.save(initial.data, initial.revision);
    let conflict = false;
    try { await other.save(stale.data, stale.revision); } catch (error) { conflict = error.status === 409; }
    check(conflict, 'Stale IndexedDB write was accepted');
    // Cause a DataCloneError after a reducer mutation. The transaction must roll back.
    let rolledBack = false;
    try { await firstDb.transact(record => { record.data.decks[0].name = 'Must roll back'; record.invalid = () => {}; return { record }; }); }
    catch { rolledBack = true; }
    check(rolledBack, 'Expected transaction failure');
    check((await other.session()).data.decks[0].name === 'IndexedDB persisted', 'Abort did not roll back');
    const backup = exportBackup(await first.exportWorkspace());
    const restored = await other.restoreWorkspace(readBackup(backup.text), saved.revision);
    check(restored.revision === saved.revision + 1, 'Restore revision was not advanced');
    await first.close(); await other.close();
    const reopened = createWorkspaceRepository({ database: createDatabase({ name }) });
    check((await reopened.session()).data.decks[0].name === 'IndexedDB persisted', 'Reopen lost data');
    await reopened.close();
    await new Promise((resolve, reject) => { const request = indexedDB.deleteDatabase(name); request.onsuccess = resolve; request.onerror = () => reject(request.error); });
    return 'Real IndexedDB conflict, abort, backup restore and reopen passed';
  })()`);
  console.log(report);
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }, sessionId);
  await evaluate(`location.hash = '#/'`); await wait(`!document.querySelector('#home-page').hidden`);
  assert.equal(await evaluate(`document.documentElement.scrollWidth <= innerWidth`), true, 'Mobile home overflows');
  await screenshot('shiori-home-mobile');
  await evaluate(`location.hash = '#/flashcards'`); await wait(`!document.querySelector('#app-shell').hidden`);
  assert.equal(await evaluate(`document.documentElement.scrollWidth <= innerWidth`), true, 'Mobile learning overflows');
  await screenshot('shiori-learning-mobile');
  assert.deepEqual(requests.filter(url => url.includes('/api/')), [], 'Browser-local app called an API');
  await send('Page.navigate', { url: origin + '/shiori/test-lab/freekick.html' }, sessionId);
  await wait(`document.querySelector('#shoot') && typeof simulate === 'function'`);
  const simulation = await evaluate(`(() => { document.querySelector('#shoot').click(); return { moving: document.querySelector('#phase').textContent, duration: simulate(settings()).duration, canvas: !!document.querySelector('canvas').getContext('2d') }; })()`);
  assert.equal(simulation.canvas, true); assert.ok(simulation.duration > 0); assert.equal(simulation.moving, 'BALL IN FLIGHT');
  await screenshot('shiori-freekick');
  assert.deepEqual(errors, [], 'Browser runtime exceptions');
  console.log('Thinking decisions and reflections: selection, autosave, resume, completion and mobile checks passed.');
  console.log('PWA: manifest/installability, installation help, complete offline reload, first-use tools, offline saves/reload, cached resource boundaries and standalone Free Kick passed.');
  console.log('Timers: navigation, pause/resume, replacement guards, laps/reload, saved routines/backups, manual phases, breathing, reduced motion and mobile checks passed.');
  console.log('Home → Learning → Test Lab, statistics, full restore, draft protection, reload, mobile, Free Kick and zero-API checks passed.');
  await send('Browser.close');
} finally {
  socket?.close();
  if (browser.exitCode === null) { browser.kill(); await Promise.race([new Promise(resolve => browser.once('exit', resolve)), pause(3000)]); }
  await new Promise(resolve => server.close(resolve));
  // Only remove this run's verified temporary browser profile.
  if (resolve(profile).startsWith(temporaryRoot + sep) && profile.split(sep).at(-1).startsWith('shiori-browser-')) {
    await rm(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 250 }).catch(() => {});
  }
}
