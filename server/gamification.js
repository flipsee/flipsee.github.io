// Rewards are account-owned, never accepted from deck files or client snapshots.
const dayAt = (now, offset) => new Date(now - offset * 60_000).toISOString().slice(0, 10);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Track server-owned completion rewards on the account store's SQLite connection.
 * advance() must run inside the same transaction as the snapshot update. Completed
 * rows are an idempotency ledger: deleting them would lose rewards and replay protection.
 */
export function createGamificationStore(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS reward_sessions (
    user_id TEXT NOT NULL REFERENCES users(id), seed TEXT NOT NULL, deck_id TEXT NOT NULL,
    mode TEXT NOT NULL, card_ids TEXT NOT NULL, progress INTEGER NOT NULL DEFAULT 0,
    misses INTEGER NOT NULL DEFAULT 0, completed_day TEXT,
    PRIMARY KEY(user_id, seed));
    CREATE INDEX IF NOT EXISTS reward_days ON reward_sessions(user_id, completed_day);`);
  // Reuse compiled statements on the per-rating hot path. All keys include user_id.
  const findSession = db.prepare('SELECT * FROM reward_sessions WHERE user_id = ? AND seed = ?');
  const findCompletion = db.prepare('SELECT completed_day FROM reward_sessions WHERE user_id = ? AND seed = ?');
  const insertSession = db.prepare('INSERT INTO reward_sessions(user_id, seed, deck_id, mode, card_ids) VALUES (?, ?, ?, ?, ?)');
  const updateSession = db.prepare('UPDATE reward_sessions SET progress = ?, misses = misses + ?, completed_day = ? WHERE user_id = ? AND seed = ?');
  const countTotals = db.prepare(`SELECT COUNT(*) AS sessions, COUNT(DISTINCT completed_day) AS days,
    COALESCE(SUM(misses), 0) AS misses, SUM(CASE WHEN mode = 'short' AND completed_day = ? THEN 1 ELSE 0 END) AS today
    FROM reward_sessions WHERE user_id = ? AND completed_day IS NOT NULL`);
  const weekly = db.prepare('SELECT completed_day AS day, COUNT(*) AS sessions FROM reward_sessions WHERE user_id = ? AND completed_day BETWEEN ? AND ? GROUP BY completed_day');
  return {
    /** Accept exactly one revealed-to-rated transition; replays/imported progress earn nothing. */
    advance(userId, previous, next, now = Date.now()) {
      const study = next.study;
      const session = study?.session;
      if (!session?.choiceSeed || !session.cardIds.length) return;
      const row = findSession.get(userId, session.choiceSeed);
      if (!row) {
        // Only a fresh queue can start earning rewards. Imported/completed progress cannot.
        if (session.index === 0) insertSession.run(userId, session.choiceSeed, study.activeDeckId, session.mode ?? 'due', JSON.stringify(session.cardIds));
        return;
      }
      const before = previous.study;
      const old = before?.session;
      // Flips, settings edits and refreshes do not advance reward progress. Exit
      // before parsing the saved queue or scanning cards for daily-limit handling.
      if (row.completed_day || old?.choiceSeed !== session.choiceSeed || !old.revealed || session.revealed
        || old.index !== row.progress || session.index !== old.index + 1) return;
      const originalIds = JSON.parse(row.card_ids);
      const offset = study.timezoneOffset ?? 0;
      const unchangedQueue = same(originalIds, session.cardIds);
      // Scheduled queues may be shortened by the existing daily card limit on the last rating.
      const limited = !unchangedQueue && row.mode === 'due' && session.index === session.cardIds.length
        && same(originalIds.slice(0, session.index), session.cardIds)
        && next.preferences.dailyLimit > 0 && next.decks.reduce((total, deck) => total + deck.cards.filter(card => card.review
          && dayAt(card.review.lastReviewedAt, offset) === dayAt(now, offset)).length, 0) >= next.preferences.dailyLimit;
      if (row.deck_id !== study.activeDeckId || row.mode !== (session.mode ?? 'due')
        || (!unchangedQueue && !limited)
        || !same(old.cardIds, originalIds) || (old.mode ?? 'due') !== row.mode
        || before.activeDeckId !== study.activeDeckId
        || !same(old.ratings, session.ratings.slice(0, -1))) return;
      const completed = session.index === session.cardIds.length;
      updateSession.run(session.index, session.ratings.at(-1).rating === 'again' ? 1 : 0, completed ? dayAt(now, offset) : null, userId, session.choiceSeed);
    },
    /** Derive display totals using server time and the last saved device offset (minutes). */
    load(userId, data, now = Date.now()) {
      const offset = data.study?.timezoneOffset ?? 0;
      const today = dayAt(now, offset);
      // Lifetime aggregation still grows with history; introduce transactional rollups
      // only after measuring it, preserving this ledger as the source of truth.
      const totals = countTotals.get(today, userId);
      const start = dayAt(now - 6 * 86400_000, offset);
      const days = weekly.all(userId, start, today);
      const week = Array.from({ length: 7 }, (_, index) => {
        const day = dayAt(now - (6 - index) * 86400_000, offset);
        return { day, sessions: days.find(item => item.day === day)?.sessions ?? 0 };
      });
      const badges = [
        { id: 'first', name: 'First steps', description: 'Complete your first session.', earned: totals.sessions >= 1 },
        { id: 'five', name: 'Finding your rhythm', description: 'Complete five sessions.', earned: totals.sessions >= 5 },
        { id: 'days', name: 'Keep coming back', description: 'Study on three different days, no streak needed.', earned: totals.days >= 3 },
        { id: 'effort', name: 'Learning takes practice', description: 'Finish a session that included a Help me / retry rating.', earned: totals.misses > 0 }
      ];
      const finished = findCompletion.get(userId, data.study?.session.choiceSeed ?? '');
      return { points: totals.sessions * 10, sessions: totals.sessions, todayShortSessions: totals.today ?? 0, today, week, badges,
        rewardSeed: data.study?.session.choiceSeed ?? null, sessionReward: finished?.completed_day ? 10 : 0 };
    }
  };
}
