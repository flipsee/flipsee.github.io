import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStaticApplication } from '../server/static-app.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const server = createStaticApplication({ root, basePath: process.env.BASE_PATH || '' });
server.listen(Number(process.env.PORT || 3000), process.env.HOST || '127.0.0.1', () => {
  console.log(`Shiori: http://${process.env.HOST || '127.0.0.1'}:${server.address().port}${process.env.BASE_PATH || ''}/`);
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close());
