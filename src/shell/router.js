import { UTILITY_TOOLS } from '../modules/utilities/catalog.js';
const ROUTES = new Set(['/', '/thinking', '/thinking/picker', '/learning', '/utilities', '/timers', '/timers/focus', '/timers/stopwatch', '/timers/routine', '/lab', '/lab/freekick', ...UTILITY_TOOLS.map(tool => '/utilities/' + tool.id)]);

export function routeFromHash(hash) {
  const route = hash.replace(/^#/, '') || '/';
  return route === '/flashcards' ? '/learning' : ROUTES.has(route) || /^\/thinking\/(?:method|decision)\/[a-z0-9-]{1,100}$/.test(route) ? route : '/not-found';
}

/** Run transitions in order. A rejected leave restores the last URL without re-mounting. */
export function createRouter({ platform = globalThis, beforeLeave = () => true, render, onError = () => {} }) {
  let current = null; let currentHash = '#/'; let pending = Promise.resolve();
  function update() {
    const hash = platform.location.hash || '#/';
    pending = pending.then(async () => {
      const route = routeFromHash(hash);
      if (current === route) return;
      if (current !== null && !await beforeLeave(current, route)) {
        platform.history.replaceState(null, '', currentHash); return;
      }
      await render(route, current);
      current = route; currentHash = hash;
    }).catch(onError);
    return pending;
  }
  platform.addEventListener('hashchange', update);
  return { start: update, stop: () => platform.removeEventListener('hashchange', update) };
}
