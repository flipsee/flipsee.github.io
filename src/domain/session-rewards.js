import { getDailyProgress } from './preferences.js';

const dayAt = (now, offset) => new Date(now - offset * 60000).toISOString().slice(0, 10);
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);

/** Local completion ledger. Prevents accidental replay; it is not a trusted leaderboard. */
export function advanceLocalRewards(records, previous, next, now = Date.now()) {
  const study = next.study; const session = study?.session;
  if (!session?.choiceSeed || !session.cardIds.length) return;
  let row = records.find(item => item.seed === session.choiceSeed);
  if (!row) {
    if (session.index === 0) records.push({ seed: session.choiceSeed, deckId: study.activeDeckId,
      mode: session.mode ?? 'due', cardIds: [...session.cardIds], progress: 0, misses: 0, completedDay: null });
    return;
  }
  const before = previous.study; const old = before?.session;
  if (row.completedDay || old?.choiceSeed !== session.choiceSeed || !old.revealed || session.revealed
    || old.index !== row.progress || session.index !== old.index + 1) return;
  const limited = row.mode === 'due' && session.index === session.cardIds.length
    && same(row.cardIds.slice(0, session.index), session.cardIds)
    && getDailyProgress(next.decks, next.preferences.dailyLimit, now).reached;
  if (row.deckId !== study.activeDeckId || row.mode !== (session.mode ?? 'due')
    || (!same(row.cardIds, session.cardIds) && !limited) || !same(old.cardIds, row.cardIds)
    || (old.mode ?? 'due') !== row.mode || before.activeDeckId !== study.activeDeckId
    || !same(old.ratings, session.ratings.slice(0, -1))) return;
  row.progress = session.index;
  if (session.ratings.at(-1).rating === 'again') row.misses++;
  if (session.index === session.cardIds.length) row.completedDay = dayAt(now, study.timezoneOffset ?? 0);
}

export function localRewardSummary(records, data, now = Date.now()) {
  const offset = data.study?.timezoneOffset ?? 0;
  const today = dayAt(now, offset);
  const completed = records.filter(item => item.completedDay);
  const days = new Set(completed.map(item => item.completedDay)).size;
  const badges = [
    { id: 'first', name: 'First steps', description: 'Complete your first session.', earned: completed.length >= 1 },
    { id: 'five', name: 'Finding your rhythm', description: 'Complete five sessions.', earned: completed.length >= 5 },
    { id: 'days', name: 'Keep coming back', description: 'Study on three different days, no streak needed.', earned: days >= 3 },
    { id: 'effort', name: 'Learning takes practice', description: 'Finish a session that included a Help me / retry rating.', earned: completed.some(item => item.misses > 0) }
  ];
  const seed = data.study?.session.choiceSeed ?? null;
  return { points: completed.length * 10, sessions: completed.length, today,
    todayShortSessions: completed.filter(item => item.mode === 'short' && item.completedDay === today).length,
    week: Array.from({ length: 7 }, (_, index) => {
      const day = dayAt(now - (6 - index) * 86400000, offset);
      return { day, sessions: completed.filter(item => item.completedDay === day).length };
    }), badges, rewardSeed: seed, sessionReward: completed.some(item => item.seed === seed) ? 10 : 0 };
}
