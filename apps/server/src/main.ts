/**
 * Server entry point.
 *
 * Env: PORT (default 8787), HOST (default 0.0.0.0), DB_PATH (default
 * ./data/sosok.sqlite), STATIC_DIR (default ../web/dist), HQ_SEED (base64
 * 32-byte seed of the HQ signing key), STAFF_TOKEN (protects staff endpoints),
 * SMS_SECRET (signing key of the SMS gateway webhook; enables /api/sms/inbound).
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

const app = await buildApp({
  dbPath,
  staticDir,
  hqSeed: process.env.HQ_SEED || undefined,
  staffToken: process.env.STAFF_TOKEN || undefined,
  smsSecret: process.env.SMS_SECRET || undefined,
  logger: { level: process.env.LOG_LEVEL ?? 'info' },
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void app.close().then(() => process.exit(0));
  });
}

await app.listen({ port, host });
app.log.info({ dbPath, staticDir }, 'SOSok server ready');
