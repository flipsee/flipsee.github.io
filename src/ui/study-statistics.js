import { studySummary, studyActivity, upcomingWorkload } from '../domain/study-statistics.js';
import { escapeHtml } from './html.js';
import { ratingLabels } from './study-copy.js';

const METRICS = ['stats-today', 'stats-reviews', 'stats-retention', 'stats-streak', 'stats-longest', 'stats-due'];

/** Render one server history page plus domain-calculated totals; period=0 means all time. */
export function renderStatistics(result, period = 30, now = Date.now(), kidsMode = false) {
  const $ = id => document.getElementById(id);
  const labels = ratingLabels(kidsMode);
  $('stats-good-heading').textContent = kidsMode ? labels.good : 'Recalled';
  $('stats-okay-heading').textContent = kidsMode ? labels.okay : 'Partly';
  $('stats-again-heading').textContent = kidsMode ? labels.again : 'Missed';
  $('stats-rating-heading').textContent = kidsMode ? 'How it felt' : 'Recall rating';
  const summary = studySummary(result.daily, now, period);
  const workload = upcomingWorkload(result.workload, now);
  $('stats-today').textContent = summary.today;
  $('stats-reviews').textContent = summary.total;
  $('stats-retention').textContent = summary.retention === null ? '—' : `${Math.round(summary.retention * 100)}%`;
  $('stats-streak').textContent = `${summary.currentStreak} day${summary.currentStreak === 1 ? '' : 's'}`;
  $('stats-longest').textContent = `${summary.longestStreak} day${summary.longestStreak === 1 ? '' : 's'}`;
  $('stats-due').textContent = workload.dueNow;
  $('stats-retention-detail').textContent = summary.repeatTotal
    ? kidsMode ? `${summary.repeatGood} Got it ratings out of ${summary.repeatTotal} reviews of cards you’ve studied before. Help me and Almost show where a little more practice can help.` : `${summary.repeatGood} Recalled ratings out of ${summary.repeatTotal} repeat reviews. First reviews are excluded; Partly recalled counts as not fully recalled.`
    : kidsMode ? 'Keep learning! This number will appear after you review a card you’ve studied before. It counts how often you choose Got it.' : 'No repeat reviews in this period yet. Retention is Recalled ratings divided by repeat reviews; first reviews are excluded.';
  $('stats-workload-detail').textContent = `${workload.newCards} new cards and ${workload.overdue} cards overdue from earlier days are included in due now. ${workload.laterToday} more are scheduled later today. This forecast uses current due dates, includes new cards today, and does not predict rescheduling or apply your daily limit.`;
  $('stats-tracking').textContent = `History tracking began ${new Date(result.startedAt).toLocaleString()}. Older reviews and imported schedules are not reconstructed. Study days use the local calendar date recorded when you reviewed. Streaks continue through yesterday until you study today.`;
  $('stats-breakdown').textContent = `In the selected period: ${summary.good} ${labels.good}, ${summary.okay} ${labels.okay}, ${summary.again} ${labels.again}.`;
  $('stats-activity').innerHTML = studyActivity(result.daily, now).map(day => `<tr><th scope="row">${escapeHtml(day.day)}</th><td>${day.total}</td><td>${day.good}</td><td>${day.okay}</td><td>${day.again}</td></tr>`).join('');
  $('stats-workload').innerHTML = workload.days.map((day, index) => `<tr><th scope="row">${escapeHtml(day.day)}${index === 0 ? ' (today)' : ''}</th><td>${day.count}</td></tr>`).join('');
  $('stats-history').innerHTML = result.history.length ? result.history.map(event => `<tr><td><time datetime="${escapeHtml(new Date(event.reviewedAt).toISOString())}">${escapeHtml(new Date(event.reviewedAt).toLocaleString())}</time></td><td>${escapeHtml(event.deckName)}</td><td>${escapeHtml(event.question)}</td><td>${escapeHtml(labels[event.rating])}${event.isNew ? ' · First review' : ''}</td></tr>`).join('') : '<tr><td colspan="4">No recorded reviews for this selection yet. Study a card and choose a recall rating to begin.</td></tr>';
}

/**
 * Bind cursor pagination and filters once. Request versions and account identity
 * prevent late responses from repopulating a closed dialog or another user's UI.
 */
export function connectStudyStatistics({ api, getState, stopSpeech, onUnauthorized }) {
  const $ = id => document.getElementById(id);
  let version = 0; let result = null; let page = 0; let pages = [undefined];
  function clear() {
    for (const id of METRICS) $(id).textContent = '—';
    for (const id of ['stats-retention-detail', 'stats-workload-detail', 'stats-tracking', 'stats-breakdown', 'stats-page']) $(id).textContent = '';
    for (const id of ['stats-activity', 'stats-workload', 'stats-history']) $(id).innerHTML = '';
    $('stats-error').textContent = '';
  }
  function controls(loading) {
    $('stats-loading').hidden = !loading;
    for (const id of ['stats-scope', 'stats-period', 'stats-refresh']) $(id).disabled = loading;
    $('stats-newer').disabled = loading || page === 0;
    $('stats-older').disabled = loading || !result?.nextCursor;
  }
  async function load(before, target = 0) {
    const requestVersion = ++version; const accountState = getState();
    if (!accountState) return;
    clear(); controls(true);
    try {
      const response = await api.statistics({ deckId: $('stats-scope').value === 'all' ? undefined : $('stats-scope').value, before });
      if (requestVersion !== version || getState() !== accountState || !$('statistics').open) return;
      result = response; pages[target] = before; page = target;
      renderStatistics(result, Number($('stats-period').value), Date.now(), getState()?.preferences?.kidsMode === true);
      $('stats-page').textContent = `Page ${page + 1} · up to 50 reviews per page, newest saved first`;
    } catch (error) {
      if (requestVersion !== version || getState() !== accountState) return;
      result = null;
      if (error.status === 401) onUnauthorized();
      else $('stats-error').textContent = error.message;
    } finally { if (requestVersion === version) controls(false); }
  }
  function reset() { pages = [undefined]; page = 0; result = null; return load(); }
  $('open-statistics').addEventListener('click', () => {
    const state = getState(); if (!state) return;
    stopSpeech();
    $('stats-scope').innerHTML = '<option value="all">All decks (including deleted deck history)</option>' + state.decks.map(deck => `<option value="${escapeHtml(deck.id)}">${escapeHtml(deck.name)}</option>`).join('');
    $('stats-scope').value = 'all'; $('stats-period').value = '30';
    $('statistics').showModal(); return reset();
  });
  $('close-statistics').addEventListener('click', () => $('statistics').close());
  $('statistics').addEventListener('close', () => { version++; result = null; pages = [undefined]; page = 0; clear(); $('stats-scope').innerHTML = ''; controls(false); });
  $('stats-refresh').addEventListener('click', reset);
  $('stats-scope').addEventListener('change', reset);
  $('stats-period').addEventListener('change', () => { if (result) renderStatistics(result, Number($('stats-period').value), Date.now(), getState()?.preferences?.kidsMode === true); });
  $('stats-newer').addEventListener('click', () => { if (page > 0) return load(pages[page - 1], page - 1); });
  $('stats-older').addEventListener('click', () => { if (result?.nextCursor) return load(result.nextCursor, page + 1); });
}
