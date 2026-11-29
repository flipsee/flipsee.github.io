import { mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAccountStore } from './server/account-store.js';
import { createApplication } from './server/http-app.js';

// Process composition only: server modules stay importable without opening a port.
// Persist DATA_DIR (including SQLite sidecars); separate replica databases do not sync.
const root = dirname(fileURLToPath(import.meta.url));
const dataDirectory = resolve(process.env.DATA_DIR || resolve(root, '.data'));
mkdirSync(dataDirectory, { recursive: true });
const origin = process.env.APP_ORIGIN ? new URL(process.env.APP_ORIGIN).origin : '';
if (process.env.NODE_ENV === 'production' && !origin.startsWith('https://')) throw new Error('Set APP_ORIGIN to your public HTTPS origin in production.');
const store = createAccountStore(resolve(dataDirectory, 'still.sqlite'));
const server = createApplication({ store, root, origin, secureCookies: origin.startsWith('https://') });
server.listen(Number(process.env.PORT || 3000), process.env.HOST || '127.0.0.1', () => console.log(`Still is ready on ${process.env.HOST || '127.0.0.1'}:${server.address().port}`));
/** Drain HTTP requests before closing their shared SQLite connection. */
function shutdown() { server.close(() => { store.close(); process.exit(0); }); }
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
