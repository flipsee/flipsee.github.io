import { DIFFICULT_WINDOW } from '../src/domain/difficult-cards.js';
export { validateReviewEvent } from '../src/domain/review-event.js';

/** Account-scoped append-only review history, sharing the account transaction connection. */
export function createStatisticsStore(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS review_tracking (
      user_id TEXT PRIMARY KEY REFERENCES users(id), started_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS review_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL REFERENCES users(id),
      deck_id TEXT NOT NULL, deck_name TEXT NOT NULL, card_id TEXT NOT NULL, question TEXT NOT NULL,
      type TEXT NOT NULL, rating TEXT NOT NULL, reviewed_at INTEGER NOT NULL, local_day TEXT NOT NULL, is_new INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS review_events_days ON review_events(user_id, local_day);
    CREATE INDEX IF NOT EXISTS review_events_decks ON review_events(user_id, deck_id, id);
    CREATE INDEX IF NOT EXISTS review_events_cards ON review_events(user_id, deck_id, card_id, id);`);
  db.prepare('INSERT OR IGNORE INTO review_tracking SELECT id, ? FROM users').run(Date.now());
  return {
    register(userId) { db.prepare('INSERT INTO review_tracking VALUES (?, ?)').run(userId, Date.now()); },
    /**
     * Fill missing legacy evidence only when the latest recorded rating/timestamp agrees.
     * Mutates the freshly parsed snapshot, never the database. The window bounds returned
     * evidence, but ranking still examines this user's history: profile before large-scale use.
     */
    hydrateDifficulty(userId, data) {
      const missing = data.decks.flatMap(deck => deck.cards.filter(card => card.review && card.review.recentRatings === undefined).map(card => ({ deckId: deck.id, card })));
      if (!missing.length) return data;
      const rows = db.prepare(`SELECT deck_id, card_id, rating, reviewed_at FROM (
        SELECT deck_id, card_id, rating, reviewed_at, ROW_NUMBER() OVER (PARTITION BY deck_id, card_id ORDER BY id DESC) AS position
        FROM review_events WHERE user_id = ?
      ) WHERE position <= ? ORDER BY position DESC`).all(userId, DIFFICULT_WINDOW);
      const groups = new Map();
      for (const row of rows) {
        const key = JSON.stringify([row.deck_id, row.card_id]);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(row);
      }
      for (const { deckId, card } of missing) {
        const events = groups.get(JSON.stringify([deckId, card.id]));
        const latest = events?.at(-1);
        // Reuse recorded evidence only when it agrees with the current card schedule.
        if (latest?.reviewed_at === card.review.lastReviewedAt && latest.rating === card.review.lastRating && events.length <= card.review.reviews) {
          card.review.recentRatings = events.map(event => event.rating);
        }
      }
      return data;
    },
    /** Append a validated event inside the account save transaction; never call on practice. */
    record(userId, event) {
      db.prepare('INSERT INTO review_events (user_id, deck_id, deck_name, card_id, question, type, rating, reviewed_at, local_day, is_new) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(userId, event.deckId, event.deckName, event.cardId, event.question, event.type, event.rating, event.reviewedAt, event.day, event.isNew);
    },
    /**
     * Return daily aggregates and a newest-first page of at most 50 events.
     * before is an exclusive event-ID cursor, avoiding OFFSET drift as reviews arrive.
     * Daily aggregates are all-time; UI periods must not change longest-streak history.
     */
    load(userId, { deckId, before } = {}) {
      if ((deckId !== undefined && (typeof deckId !== 'string' || !deckId || deckId.length > 200))
        || (before !== undefined && (!Number.isSafeInteger(before) || before < 1))) throw Object.assign(new Error('Invalid statistics filter.'), { status: 400 });
      const where = 'user_id = ?' + (deckId === undefined ? '' : ' AND deck_id = ?');
      const parameters = deckId === undefined ? [userId] : [userId, deckId];
      const daily = db.prepare(`SELECT local_day AS day, COUNT(*) AS total,
        SUM(rating = 'good') AS good, SUM(rating = 'okay') AS okay, SUM(rating = 'again') AS again,
        SUM(is_new = 0) AS repeatTotal, SUM(is_new = 0 AND rating = 'good') AS repeatGood
        FROM review_events WHERE ${where} GROUP BY local_day ORDER BY local_day`).all(...parameters);
      const history = db.prepare(`SELECT id, deck_id AS deckId, deck_name AS deckName, card_id AS cardId,
        question, type, rating, reviewed_at AS reviewedAt, local_day AS day, is_new AS isNew
        FROM review_events WHERE ${where}${before === undefined ? '' : ' AND id < ?'} ORDER BY id DESC LIMIT 51`)
        .all(...parameters, ...(before === undefined ? [] : [before]));
      const more = history.length > 50;
      if (more) history.pop();
      return { startedAt: db.prepare('SELECT started_at AS startedAt FROM review_tracking WHERE user_id = ?').get(userId)?.startedAt,
        daily, history, nextCursor: more ? history.at(-1).id : null };
    }
  };
}
