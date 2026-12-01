import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { timingSafeEqual } from 'node:crypto';
import { failure } from './account-store.js';

const LIMIT = 5 * 1024 * 1024;
/**
 * Build (but do not listen on) the HTTP server; inject a store/root for integration tests.
 * Authenticate before accessing account data and derive user IDs only from sessions.
 * This single-process adapter uses in-memory auth throttling; shared deployments
 * need an explicit proxy/IP policy and a shared limiter, not forwarded-header guesses.
 */
export function createApplication({ store, root, origin = '', secureCookies = false, authAttempts = 40 }) {
  const cookieName = secureCookies ? '__Host-still_session' : 'still_session';
  const attempts = new Map();
  const cookie = (value, maxAge) => `${cookieName}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secureCookies ? '; Secure' : ''}`;
  /** Read only this application's cookie; opaque token validation belongs to the store. */
  function sessionToken(request) {
    return request.headers.cookie?.split(';').map(item => item.trim()).find(item => item.startsWith(cookieName + '='))?.slice(cookieName.length + 1) || '';
  }
  /** Account responses are never cacheable, including errors. */
  function respond(response, status, body) {
    response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify(body));
  }
  /** Bound streamed JSON by actual bytes as well as Content-Length before parsing it. */
  async function body(request) {
    if (!/^application\/json(?:;|$)/i.test(request.headers['content-type'] || '')) throw failure(415, 'Send JSON data.');
    if (Number(request.headers['content-length']) > LIMIT) throw failure(413, 'Your library is too large (maximum 5 MB).');
    const chunks = []; let size = 0;
    for await (const chunk of request) {
      size += chunk.length;
      if (size > LIMIT) throw failure(413, 'Your library is too large (maximum 5 MB).');
      chunks.push(chunk);
    }
    let parsed;
    try { parsed = JSON.parse(Buffer.concat(chunks).toString()); } catch { throw failure(400, 'Invalid JSON.'); }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw failure(400, 'Send a JSON object.');
    return parsed;
  }
  return createServer(async (request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'same-origin');
    response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    if (secureCookies) response.setHeader('Strict-Transport-Security', 'max-age=31536000');
    try {
      const requestUrl = new URL(request.url, 'http://localhost');
      const pathname = requestUrl.pathname;
      if (pathname === '/test-lab/freekick.html') response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'self'");
      if (pathname.startsWith('/api/')) {
        const mutating = !['GET', 'HEAD'].includes(request.method);
        if (mutating) {
          const expectedOrigin = origin || `http://${request.headers.host}`;
          if (request.headers['x-still-request'] !== '1' || request.headers['sec-fetch-site'] === 'cross-site'
            || (request.headers.origin && request.headers.origin !== expectedOrigin)) throw failure(403, 'This request is not allowed.');
        }
        const token = sessionToken(request);
        if (['/api/login', '/api/register'].includes(pathname) && request.method === 'POST') {
          const key = request.socket.remoteAddress;
          const now = Date.now();
          if (attempts.size > 1000) for (const [ip, item] of attempts) if (item.until <= now) attempts.delete(ip);
          const bucket = attempts.get(key);
          const next = !bucket || bucket.until <= now ? { count: 1, until: now + 10 * 60_000 } : { ...bucket, count: bucket.count + 1 };
          attempts.set(key, next);
          if (next.count > authAttempts) { response.setHeader('Retry-After', String(Math.ceil((next.until - now) / 1000))); throw failure(429, 'Too many sign-in attempts. Please try again later.'); }
          const values = await body(request);
          const nextToken = pathname === '/api/register' ? await store.register(values.username, values.password, values.name) : await store.login(values.username, values.password);
          store.logout(token);
          response.setHeader('Set-Cookie', cookie(nextToken, 30 * 24 * 60 * 60));
          const signedIn = store.session(nextToken);
          return respond(response, 200, { ...signedIn, ...store.load(signedIn.user.id) });
        }
        const session = store.session(token);
        if (!session) throw failure(401, 'Please sign in to continue.');
        if (mutating) {
          const csrf = request.headers['x-csrf-token'];
          if (typeof csrf !== 'string' || Buffer.byteLength(csrf) !== Buffer.byteLength(session.csrf) || !timingSafeEqual(Buffer.from(csrf), Buffer.from(session.csrf))) throw failure(403, 'Your session could not be verified. Please reload.');
        }
        if (pathname === '/api/session' && request.method === 'GET') return respond(response, 200, { ...session, ...store.load(session.user.id) });
        if (pathname === '/api/data' && request.method === 'GET') return respond(response, 200, store.load(session.user.id));
        if (pathname === '/api/statistics' && request.method === 'GET') {
          const before = requestUrl.searchParams.get('before');
          return respond(response, 200, store.statistics(session.user.id, {
            deckId: requestUrl.searchParams.has('deckId') ? requestUrl.searchParams.get('deckId') : undefined,
            before: before === null ? undefined : /^\d+$/.test(before) ? Number(before) : NaN
          }));
        }
        if (pathname === '/api/data' && request.method === 'PUT') {
          const values = await body(request);
          return respond(response, 200, store.save(session.user.id, values.data, values.revision, values.reviewEvent));
        }
        if (pathname === '/api/logout' && request.method === 'POST') {
          store.logout(token); response.setHeader('Set-Cookie', cookie('', 0));
          return respond(response, 200, { ok: true });
        }
        throw failure(404, 'API route not found.');
      }
      if (!['GET', 'HEAD'].includes(request.method)) throw failure(405, 'Method not allowed.');
      // New browser modules must fit this allowlist; never expose arbitrary workspace files.
      const allowed = ['/', '/index.html', '/styles.css', '/freekick.html', '/test-lab/freekick.html', '/manifest.webmanifest', '/service-worker.js'].includes(pathname)
        || /^\/icons\/[a-z0-9-]+\.png$/.test(pathname)
        || /^\/src\/[a-z0-9/-]+\.js$/.test(pathname)
        || /^\/styles\/[a-z0-9-]+\.css$/.test(pathname)
        || /^\/data\/[a-z0-9-]+\.json$/.test(pathname);
      if (!allowed) throw failure(404, 'Not found.');
      const file = resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
      if (!file.startsWith(root + sep)) throw failure(404, 'Not found.');
      let content;
      try { content = await readFile(file); } catch { throw failure(404, 'Not found.'); }
      const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
      const type = types[extname(file)];
      response.writeHead(200, { 'Content-Type': type === 'image/png' ? type : `${type}; charset=utf-8`, 'Cache-Control': 'no-store' });
      response.end(request.method === 'HEAD' ? undefined : content);
    } catch (error) {
      if (!error.status) console.error('Request failed:', error.message);
      if (!response.headersSent) respond(response, error.status || 500, { error: error.status ? error.message : 'The server could not save or load your data. Please try again.' });
      else response.end();
    }
  });
}
