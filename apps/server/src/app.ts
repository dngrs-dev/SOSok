/**
 * Fastify app: sync API, health check, static PWA hosting.
 * Other modules plug in through `app.store` (e.g. `store.onOpsAdded` for the
 * verification worker) and by registering their own routes.
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import compress from '@fastify/compress';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import {
  broadcastRequestSchema,
  type BroadcastsResponse,
  deviceIdFromPublicKey,
  type HealthResponse,
  type Op,
  partitionValidOps,
  SYNC_MAX_BATCH_BYTES,
  SYNC_PAGE_SIZE,
  syncRequestSchema,
  type SyncResponse,
  verifyOp,
} from '@sosok/shared';
import { registerEvents } from './events.js';
import { Hq } from './hq.js';
import { OpStore } from './store.js';

export const SERVER_VERSION = '0.1.0';

/** Body limit: one batch of ops plus envelope and a public key. */
const BODY_LIMIT = SYNC_MAX_BATCH_BYTES * 2;

export interface AppOptions {
  /** SQLite file path; `:memory:` for tests. */
  dbPath?: string;
  /** Directory with the built PWA (`apps/web/dist`); served if it exists. */
  staticDir?: string;
  /** Ops per sync response page. */
  pageSize?: number;
  logger?: FastifyServerOptions['logger'];
  /** Base64 32-byte seed of the HQ signing key (env `HQ_SEED`). */
  hqSeed?: string;
  /**
   * Token staff must send in `x-staff-token` to create broadcasts (env
   * `STAFF_TOKEN`). Without it, staff endpoints are open (local demo only).
   */
  staffToken?: string;
}

/** `GET /api/hq` response: the key phones pin to verify broadcasts. */
export interface HqInfo {
  deviceId: string;
  publicKey: string;
}

declare module 'fastify' {
  interface FastifyInstance {
    store: OpStore;
    hq: Hq;
  }
}

/**
 * Signature policy: once the server knows a device's public key, every op
 * authored by that device must carry a valid signature. Ops from devices with
 * no known key (relayed via QR before the author ever synced, or created from
 * SMS) are accepted unsigned.
 */
function checkSignatures(store: OpStore, ops: Op[]) {
  const valid: Op[] = [];
  const rejected: { opId: string; reason: string }[] = [];
  const keys = new Map<string, string | undefined>();
  for (const op of ops) {
    if (!keys.has(op.deviceId)) keys.set(op.deviceId, store.getDevicePublicKey(op.deviceId));
    const publicKey = keys.get(op.deviceId);
    if (publicKey && !verifyOp(op, publicKey)) {
      rejected.push({ opId: op.opId, reason: 'invalid signature' });
    } else {
      valid.push(op);
    }
  }
  return { valid, rejected };
}

export async function buildApp(options: AppOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: options.logger ?? false,
    bodyLimit: BODY_LIMIT,
    // SSE streams never end on their own; close them on shutdown.
    forceCloseConnections: true,
  });
  const store = new OpStore(options.dbPath ?? ':memory:');
  app.decorate('store', store);
  app.decorate('hq', new Hq(store, options.hqSeed));
  app.addHook('onClose', async () => store.close());

  // No cookies or auth headers are used, so any origin may call the API
  // (handy for the Vite dev server and for HQ laptops on another host).
  await app.register(cors, { origin: true });

  // Responses are gzip/brotli-compressed when the client accepts it; request
  // bodies with `Content-Encoding: gzip|deflate` (phones save traffic) are
  // decompressed transparently.
  await app.register(compress, { global: true, threshold: 1024 });

  app.get('/api/health', async (): Promise<HealthResponse> => {
    return { ok: true, time: Date.now(), version: SERVER_VERSION };
  });

  const pageSize = options.pageSize ?? SYNC_PAGE_SIZE;

  app.post('/api/sync', async (request, reply) => {
    const parsed = syncRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid sync request' });
    }
    const { deviceId, cursor, publicKey } = parsed.data;
    const rawOps = (request.body as { ops: unknown[] }).ops;
    if (Buffer.byteLength(JSON.stringify(rawOps)) > SYNC_MAX_BATCH_BYTES) {
      return reply.code(413).send({ error: 'ops batch exceeds 32 KB' });
    }

    if (publicKey !== undefined && deviceIdFromPublicKey(publicKey) !== deviceId) {
      return reply.code(400).send({ error: 'deviceId does not match publicKey' });
    }
    store.touchDevice(deviceId, publicKey);
    const checked = partitionValidOps(rawOps);
    const { valid, rejected } = checkSignatures(store, checked.valid);
    rejected.unshift(...checked.rejected);
    const ingest = store.ingest(valid);
    if (ingest.added.length > 0) {
      request.log.info({ deviceId, added: ingest.added.length }, 'ops ingested');
    }

    const page = store.opsSince(cursor, pageSize, deviceId);
    const response: SyncResponse = {
      cursor: page.cursor,
      ops: page.ops,
      more: page.more,
      accepted: valid.map((op) => op.opId),
      rejected,
    };
    return response;
  });

  app.get('/api/hq', async (): Promise<HqInfo> => {
    return { deviceId: app.hq.deviceId, publicKey: app.hq.publicKey };
  });

  app.get<{ Querystring: { since?: string } }>('/api/broadcasts', async (request) => {
    const since = Math.max(0, Number(request.query.since ?? 0) || 0);
    const response: BroadcastsResponse = { broadcasts: store.broadcastsSince(since) };
    return response;
  });

  app.post('/api/broadcast', async (request, reply) => {
    if (options.staffToken && request.headers['x-staff-token'] !== options.staffToken) {
      return reply.code(401).send({ error: 'staff token required' });
    }
    const parsed = broadcastRequestSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid broadcast' });
    const broadcast = app.hq.broadcast(parsed.data.kind, parsed.data.payload);
    request.log.info({ seq: broadcast.seq, kind: broadcast.kind }, 'broadcast created');
    return reply.code(201).send(broadcast);
  });

  registerEvents(app);

  const staticDir = options.staticDir && resolve(options.staticDir);
  if (staticDir && existsSync(staticDir)) {
    await app.register(fastifyStatic, { root: staticDir, wildcard: false });
    // SPA fallback: client-side routes (/sztab, /wolontariusz) get index.html.
    app.setNotFoundHandler((request, reply) => {
      if (request.method === 'GET' && !request.url.startsWith('/api/')) {
        return reply.sendFile('index.html');
      }
      return reply.code(404).send({ error: 'not found' });
    });
  }

  return app;
}
