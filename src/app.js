import { createWorkspaceRepository } from './shared/storage/workspace-repository.js';
import { connectWorkspaceBackup } from './shell/workspace-backup.js';
import { createRouter } from './shell/router.js';
import { mountUtilities } from './modules/utilities/utilities.js';
import { createGlobalActionGuard, hasOpenDialog } from './shell/global-actions.js';
import { mountTimers } from './modules/timers/timers.js';
import { connectPwa } from './shell/pwa.js';

// Shiori composition root. Feature controllers mount once; routes activate/deactivate them.
const $ = id => document.getElementById(id);
const repository = createWorkspaceRepository();
const utilities = mountUtilities({ root: $('utilities-page') });
const timers = mountTimers({ root: $('timers-page'), mini: $('timer-mini'), repository });
let learning; let mounting; let thinking; let currentRoute;
let theme = 'system';
const media = globalThis.matchMedia?.('(prefers-color-scheme: dark)');
function appearance() {
  document.documentElement.setAttribute('data-theme', theme === 'system' ? (media?.matches ? 'dark' : 'light') : theme);
}
media?.addEventListener('change', appearance);
appearance();
const status = message => { $('workspace-status').textContent = message; };

async function ensureLearning() {
  if (learning) return learning;
  if (!mounting) mounting = import('./modules/learning/learning.js').then(async ({ mountLearning }) => {
    learning = await mountLearning({ repository, onPreferencesChange: preferences => { theme = preferences.appearance; appearance(); } });
    return learning;
  });
  return mounting;
}

const globalActions = createGlobalActionGuard({
  isBlocked: () => backup.busy || hasOpenDialog() || !timers.canLeave() || (learning && !learning.canLeave()),
  flush: () => currentRoute?.startsWith('/thinking') && thinking ? thinking.beforeLeave() : true,
  onStatus: status
});
const backup = connectWorkspaceBackup({ repository, onStatus: status, requestOpen: open => globalActions.run(open), onRestore: async result => {
  theme = result.data.preferences.appearance; appearance();
  if (learning) await learning.reload();
  thinking?.resetTransient();
  await timers.afterRestore();
  if (currentRoute?.startsWith('/thinking')) {
    // Restored backups may remove the worksheet currently displayed.
    thinking.deactivate();
    if (currentRoute === '/thinking') await thinking.activate('/thinking');
    else location.hash = '#/thinking';
  }
} });

const router = createRouter({
  async beforeLeave() {
    if (globalActions.busy || backup.busy || hasOpenDialog() || !timers.canLeave() || (learning && !learning.canLeave())) {
      status('Finish the current save or close the open dialog before navigating.'); return false;
    }
    if (currentRoute?.startsWith('/thinking') && thinking && !await thinking.beforeLeave()) return false;
    return true;
  },
  async render(route) {
    currentRoute = route;
    learning?.deactivate();
    thinking?.deactivate();
    timers.deactivate();
    for (const id of ['home-page', 'thinking-page', 'utilities-page', 'timers-page', 'lab-page', 'freekick-page', 'site-message', 'app-shell']) $(id).hidden = true;
    $('freekick-frame').removeAttribute('src');
    document.body.dataset.route = route === '/learning' ? 'learning' : 'shell';
    for (const link of document.querySelectorAll('.shiori-nav a')) {
      const selected = link.dataset.route === route || (['/lab', '/thinking', '/utilities', '/timers'].includes(link.dataset.route) && route.startsWith(link.dataset.route + '/'));
      if (selected) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
    }
    document.title = `${route === '/' ? 'A little room to think' : route === '/learning' ? 'Learning' : route === '/utilities' ? 'Work & Dev Utilities' : route.startsWith('/thinking') ? 'Thinking & Decisions' : route.startsWith('/lab') ? 'Test Lab' : 'Page not found'} · Shiori`;
    if (route.startsWith('/thinking')) {
      try {
        if (!thinking) {
          const { mountThinking } = await import('./modules/thinking/thinking.js');
          thinking = mountThinking({ repository, root: $('thinking-page'), onStatus: status });
        }
        await thinking.activate(route);
        if (route === '/thinking/picker') {
          document.title = 'Quick Pick · Shiori';
          status('Quick Pick · Your choices stay in page memory and clear on reload.');
        } else status('Thinking & Decisions · Saved in this browser. Export your decisions for safekeeping.');
      } catch (error) {
        $('thinking-page').hidden = true;
        showError('Thinking could not open', error.message);
      }
    } else if (route === '/learning') {
      try {
        status('Opening Learning…');
        await (await ensureLearning()).activate();
        status('Saved on this device · Use a workspace backup to transfer to another browser.');
        $('study-tab').focus();
      } catch (error) {
        $('app-shell').hidden = true;
        showError('Learning could not open', error.message + ' Reload after resolving the storage problem.');
      }
    } else if (route === '/utilities' || route.startsWith('/utilities/')) {
      utilities.activate(route);
      status('Work & Dev Utilities · Text is processed in this browser and is not saved.');
    } else if (route === '/timers' || route.startsWith('/timers/')) {
      await timers.activate(route);
      status('Timers & Routines · Saved routines are included in workspace backups.');
    } else if (route === '/') {
      $('home-page').hidden = false; $('home-title').focus();
    } else if (route === '/lab') {
      $('lab-page').hidden = false; $('lab-title').focus();
    } else if (route === '/lab/freekick') {
      $('freekick-page').hidden = false;
      $('freekick-frame').src = new URL('../test-lab/freekick.html', import.meta.url).href;
    } else showError('Page not found', 'This trail does not lead to a tool yet. Head home to choose another.');
  },
  onError(error) { showError('This page could not open', error.message); }
});

function showError(title, detail) {
  $('site-message').hidden = false;
  $('site-message-title').textContent = title;
  $('site-message-detail').textContent = detail;
  $('site-message-title').focus(); status(detail);
}

$('workspace-settings').addEventListener('click', () => globalActions.run(async () => {
    const controller = await ensureLearning();
    if (currentRoute !== '/learning') await controller.reload();
    if (controller.canLeave()) controller.settings();
}));

async function updateWorkspace() {
  try {
    const result = await repository.session();
    theme = result.data.preferences.appearance; appearance();
    status(currentRoute === '/thinking/picker' ? 'Quick Pick · Your choices stay in page memory and clear on reload.' : 'Saved on this device · No account needed. Keep a backup for safekeeping.');
    if (currentRoute === '/learning') await learning?.refresh();
  } catch (error) { status(error.message); }
}
globalThis.addEventListener('focus', updateWorkspace);
await updateWorkspace();
await router.start();
connectPwa({ requestOpen: open => globalActions.run(open) });
