import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, sep, extname } from 'node:path';

/** Dependency-free static host. Only public app assets can be read, never account data. */
export function createStaticApplication({ root, basePath = '' }) {
  const base = basePath.replace(/\/$/, '');
  return createServer(async (request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'same-origin');
    response.setHeader('Cache-Control', 'no-store');
    try {
      if (!['GET', 'HEAD'].includes(request.method)) { response.writeHead(405).end(); return; }
      let pathname = new URL(request.url, 'http://localhost').pathname;
      if (base && pathname === base) { response.writeHead(302, { Location: base + '/' }).end(); return; }
      if (base && !pathname.startsWith(base + '/')) { response.writeHead(404).end(); return; }
      pathname = pathname.slice(base.length);
      if (pathname === '/') pathname = '/index.html';
      const allowed = ['/index.html', '/styles.css', '/freekick.html', '/manifest.webmanifest', '/service-worker.js'].includes(pathname)
        || /^\/icons\/[a-z0-9-]+\.png$/.test(pathname)
        || /^\/src\/[a-z0-9/-]+\.js$/.test(pathname)
        || /^\/styles\/[a-z0-9-]+\.css$/.test(pathname)
        || /^\/data\/[a-z0-9-]+\.json$/.test(pathname)
        || pathname === '/test-lab/freekick.html';
      const file = resolve(root, '.' + pathname);
      if (!allowed || !file.startsWith(root + sep)) { response.writeHead(404).end(); return; }
      const simulation = pathname === '/test-lab/freekick.html';
      response.setHeader('Content-Security-Policy', simulation
        ? "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'self'"
        : "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
      const content = await readFile(file);
      const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png' }[extname(file)];
      response.writeHead(200, { 'Content-Type': type === 'image/png' ? type : `${type}; charset=utf-8` });
      response.end(request.method === 'HEAD' ? undefined : content);
    } catch { response.writeHead(404).end('Not found'); }
  });
}
