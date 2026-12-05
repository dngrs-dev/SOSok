/**
 * Server entry point.
 *
 * Env: PORT (default 8787), HOST (default 0.0.0.0), DB_PATH (default
 * ./data/sosok.sqlite), STATIC_DIR (default ../web/dist).
 */
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp } from './app.js';

const here = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT ?? 8787);
const host = process.env.HOST ?? '0.0.0.0';
const dbPath = resolve(process.env.DB_PATH ?? resolve(here, '../data/sosok.sqlite'));
const staticDir = resolve(process.env.STATIC_DIR ?? resolve(here, '../../web/dist'));

mkdirSync(dirname(dbPath), { recursive: true });

const app = await buildApp({ dbPath, staticDir, logger: { level: process.env.LOG_LEVEL ?? 'info' } });

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void app.close().then(() => process.exit(0));
  });
}

await app.listen({ port, host });
app.log.info({ dbPath, staticDir }, 'SOSok server ready');
