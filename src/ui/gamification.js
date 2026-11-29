/** Render repository-derived rewards; preserving the outer details node retains expansion. */
export function renderGamification(state, escapeHtml) {
  const $ = id => document.getElementById(id);
  const data = state.gamification;
  const kids = state.preferences.kidsMode === true;
  const unit = kids ? 'stars' : 'points';
  const goal = state.preferences.dailySessionGoal ?? 1;
  const completed = data?.todayShortSessions ?? 0;
  const activeDays = data?.week.filter(day => day.sessions > 0).length ?? 0;
  const week = (data?.week ?? []).map(day => {
    const date = new Date(`${day.day}T12:00:00Z`);
    const label = date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
    return `<li class="${day.sessions ? 'studied-day' : ''}" title="${escapeHtml(label)}: ${day.sessions} completed sessions"><span>${escapeHtml(label)}</span><strong>${day.sessions ? '●' : '○'}</strong><span>${day.sessions ? `${day.sessions} session${day.sessions === 1 ? '' : 's'}` : 'Rest day'}</span></li>`;
  }).join('');
  $('learning-progress').innerHTML = `<p><strong>${data?.points ?? 0} ${unit}</strong> · Today: ${completed} / ${goal} short sessions${completed >= goal ? ' · Goal complete!' : ''}</p>
    <progress max="${goal}" value="${Math.min(completed, goal)}" aria-label="Daily short-session goal"></progress>`;
  $('learning-history').innerHTML = `<p>${activeDays} study day${activeDays === 1 ? '' : 's'} in the past 7 days. Rest days are welcome—nothing is lost.</p>
    <ul class="consistency-week" aria-label="Completed sessions over the past seven days">${week}</ul>
    <div class="achievement-details"><h3>Achievements · ${data?.badges.filter(badge => badge.earned).length ?? 0} / 4 earned</h3><ul class="achievement-list">${(data?.badges ?? []).map(badge => `<li class="${badge.earned ? 'earned-badge' : ''}"><strong>${badge.earned ? '★' : '☆'} ${escapeHtml(badge.name)}</strong><span>${badge.earned ? 'Earned · ' : ''}${escapeHtml(badge.description)}</span></li>`).join('')}</ul></div>`;
  const finished = state.session.cardIds.length > 0 && state.session.index === state.session.cardIds.length && data?.rewardSeed === state.session.choiceSeed;
  $('session-reward').hidden = state.resting || !finished || !data?.sessionReward;
  $('session-reward').textContent = !state.resting && finished && data?.sessionReward
    ? `+${data.sessionReward} ${unit} earned · Every answer is part of learning.` : '';
  $('start-daily-practice').disabled = !state.decks.find(deck => deck.id === state.activeDeckId)?.cards.length;
}
