import { DatabaseSync } from 'node:sqlite';
import { randomBytes, randomUUID, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { newAccountData, accountName, validateAccountData } from '../src/domain/account-data.js';
import { createStatisticsStore, validateReviewEvent } from './study-statistics.js';
import { createGamificationStore } from './gamification.js';

const derive = promisify(scrypt);
const hashPassword = (password, salt) => derive(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
const hashToken = token => createHash('sha256').update(token).digest('hex');
/** Create an expected HTTP error; unexpected errors must not expose internal details. */
export function failure(status, message) { return Object.assign(new Error(message), { status }); }
/** Validate credential bounds before expensive hashing; usernames are case-insensitive. */
function credentials(username, password) {
  if (typeof username !== 'string' || !/^[a-zA-Z0-9_.-]{3,32}$/.test(username)) throw failure(400, 'Use a username of 3–32 letters, numbers, dots, hyphens or underscores.');
  if (typeof password !== 'string' || password.length < 12 || password.length > 128) throw failure(400, 'Use a password between 12 and 128 characters.');
  return username.toLowerCase();
}

/**
 * Own one SQLite connection and all account-scoped stores. Call close() on shutdown.
 * WAL improves reader/writer coexistence, but synchronous queries still block Node's
 * event loop. Keep transactions short and do not await network or password work in them.
 * The in-memory default exists for isolated tests, not production persistence.
 */
export function createAccountStore(path = ':memory:') {
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, name TEXT NOT NULL, salt TEXT NOT NULL, password_hash TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS account_data (user_id TEXT PRIMARY KEY REFERENCES users(id), revision INTEGER NOT NULL, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), csrf TEXT NOT NULL, expires_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);`);
  const statistics = createStatisticsStore(db);
  const gamification = createGamificationStore(db);
  const sessionAge = 30 * 24 * 60 * 60 * 1000;
  /** Persist only the token hash; return the opaque token for the HttpOnly cookie. */
  function newSession(userId) {
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());
    const token = randomBytes(32).toString('hex');
    db.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?)').run(hashToken(token), userId, randomBytes(32).toString('hex'), Date.now() + sessionAge);
    return token;
  }
  return {
    /** Hash outside the write transaction, then atomically create account and session. */
    async register(username, password, displayName) {
      const normalized = credentials(username, password);
      let name;
      try { name = accountName(displayName || username); } catch (error) { throw failure(400, error.message); }
      const salt = randomBytes(16).toString('hex');
      const passwordHash = (await hashPassword(password, salt)).toString('hex');
      const id = randomUUID();
      db.exec('BEGIN IMMEDIATE');
      try {
        if (db.prepare('SELECT id FROM users WHERE username = ?').get(normalized)) throw failure(409, 'That username is already taken.');
        db.prepare('INSERT INTO users VALUES (?, ?, ?, ?, ?)').run(id, normalized, name, salt, passwordHash);
        db.prepare('INSERT INTO account_data VALUES (?, 0, ?)').run(id, JSON.stringify(newAccountData()));
        statistics.register(id);
        const token = newSession(id);
        db.exec('COMMIT');
        return token;
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    },
    /** Verify a password and create a device session without invalidating other devices. */
    async login(username, password) {
      const normalized = credentials(username, password);
      const user = db.prepare('SELECT * FROM users WHERE username = ?').get(normalized);
      const actual = await hashPassword(password, user?.salt || '00000000000000000000000000000000');
      const expected = user ? Buffer.from(user.password_hash, 'hex') : Buffer.alloc(64);
      if (!timingSafeEqual(actual, expected) || !user) throw failure(401, 'The username or password is incorrect.');
      return newSession(user.id);
    },
    /** Resolve an unexpired cookie token to a user identity and its CSRF token. */
    session(token) {
      if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
      const row = db.prepare('SELECT users.id, users.username, users.name, sessions.csrf FROM sessions JOIN users ON users.id = sessions.user_id WHERE token_hash = ? AND expires_at > ?').get(hashToken(token), Date.now());
      return row ? { user: { id: row.id, username: row.username, name: row.name }, csrf: row.csrf } : null;
    },
    /** Revoke only this device's session; account data and other sessions remain intact. */
    logout(token) { if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token)); },
    /** Return a revisioned snapshot plus derived history/rewards; userId comes from auth. */
    load(userId) {
      const row = db.prepare('SELECT revision, data FROM account_data WHERE user_id = ?').get(userId);
      if (!row) throw failure(404, 'Account data was not found.');
      const data = statistics.hydrateDifficulty(userId, JSON.parse(row.data));
      return { revision: row.revision, data: { ...data, gamification: gamification.load(userId, data) } };
    },
    /**
     * Compare-and-swap the account snapshot and record its review/reward effects atomically.
     * Stale revisions fail with 409 rather than merging independent device edits.
     * Mutates the request snapshot to canonical server review data; never trust rewards.
     */
    save(userId, data, revision, reviewEvent) {
      if (!Number.isSafeInteger(revision) || revision < 0) throw failure(400, 'Invalid data revision.');
      try { validateAccountData(data); } catch (error) { throw failure(400, error.message); }
      db.exec('BEGIN IMMEDIATE');
      try {
        const previous = db.prepare('SELECT data, revision FROM account_data WHERE user_id = ?').get(userId);
        if (!previous || previous.revision !== revision) throw failure(409, 'Your account changed on another device. Load the latest data before saving.');
        const previousData = JSON.parse(previous.data);
        const event = reviewEvent === undefined ? null : validateReviewEvent(statistics.hydrateDifficulty(userId, previousData), data, reviewEvent);
        if (event) data.decks.find(deck => deck.id === event.deckId).cards.find(card => card.id === event.cardId).review = event.review;
        gamification.advance(userId, previousData, data);
        // Client-supplied rewards are ignored, including saves from older clients.
        delete data.gamification;
        db.prepare('UPDATE account_data SET data = ?, revision = revision + 1 WHERE user_id = ? AND revision = ?').run(JSON.stringify(data), userId, revision);
        if (event) statistics.record(userId, event);
        // Finish all fallible response queries before COMMIT. Otherwise a query error
        // could report a failed save after the data was already irreversibly committed.
        const result = { revision: revision + 1, data: { ...data, gamification: gamification.load(userId, data) } };
        db.exec('COMMIT');
        return result;
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    },
    /** Combine append-only review history with current due dates, including deleted history. */
    statistics(userId, options) {
      const result = statistics.load(userId, options);
      const row = db.prepare('SELECT data FROM account_data WHERE user_id = ?').get(userId);
      const decks = row ? JSON.parse(row.data).decks : [];
      return { ...result, workload: decks.filter(deck => !options?.deckId || deck.id === options.deckId).map(deck => ({
        id: deck.id, name: deck.name, cards: deck.cards.map(card => card.review ? { review: { dueAt: card.review.dueAt } } : {})
      })) };
    },
    close() { db.close(); }
  };
}
