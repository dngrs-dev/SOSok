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
import Fastify, {
  type FastifyInstance,
  type FastifyRequest,
  type FastifyServerOptions,
} from 'fastify';
import {
  broadcastRequestSchema,
  type BroadcastsResponse,
  deviceIdFromPublicKey,
  type HealthResponse,
  type ImportResult,
  type Op,
  encodeEter,
  isPhotoOp,
  toBase64,
  partitionAuthorizedOps,
  partitionValidOps,
  SYNC_MAX_BATCH_BYTES,
  SYNC_PAGE_SIZE,
  parseHlc,
  syncRequestSchema,
  verifyVolunteerPresence,
  type VolunteersResponse,
  type SyncResponse,
  verifyOp,
} from '@sosok/shared';
import { registerEvents } from './events.js';
import { registerGeocode, type GeocodeOptions } from './geocode.js';
import { ulid } from 'ulid';
import { Hq } from './hq.js';
import { loadPoiFile } from './poi.js';
import { OpStore } from './store.js';
import { createVerificationStore, type VerificationStore } from './verification-store.js';
import { registerSmsInbound } from './sms/inbound.js';
import { registerVerificationRoutes } from './verification/routes.js';
import {
  startVerificationWorker,
  type VerificationWorker,
  type WorkerOptions,
} from './verification/worker.js';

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
  /**
   * `poi.geojson` with the OSM resources the phones ship, so verification
   * sees every shelter and hospital. Default: `<staticDir>/data/poi.geojson`.
   */
  poiPath?: string;
  /**
   * Signing key of the SMS Gateway for Android webhook (env `SMS_SECRET`).
   * Without it `POST /api/sms/inbound` is not registered.
   */
  smsSecret?: string;
  /** Address search through Photon (`GET /api/geocode`); fetch is injected in tests. */
  geocode?: GeocodeOptions;
  /** Verification worker settings; `false` turns it off (unit tests). */
  verificationWorker?: WorkerOptions | false;
}

/** `GET /api/hq` response: the key phones pin to verify broadcasts. */
export interface HqInfo {
  deviceId: string;
  publicKey: string;
}

/** Result of `app.importOps`: counts plus per-op outcome for the sync reply. */
export interface ServerImportResult extends ImportResult {
  /** opIds stored now or already known. */
  accepted: string[];
  /** opIds refused (validation or signature), with a reason. */
  rejectedOps: { opId: string; reason: string }[];
}

declare module 'fastify' {
  interface FastifyInstance {
    store: OpStore;
    hq: Hq;
    /**
     * Validate, check signatures and store ops from any channel (HTTP sync,
     * SMS webhook, QR courier). Idempotent by opId.
     */
    importOps(raw: readonly unknown[]): ServerImportResult;
    /** Data in / incidents out for the verification worker (M3). */
    verification: VerificationStore;
    /** Recomputes incidents when ops arrive; undefined when turned off. */
    verificationWorker?: VerificationWorker;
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

/** Text of an announcement payload (`{ message }`, `{ text }` or a string). */
function announcementText(payload: unknown): string | undefined {
  if (typeof payload === 'string') return payload.trim() || undefined;
  if (payload && typeof payload === 'object') {
    const { message, text } = payload as { message?: unknown; text?: unknown };
    const value = typeof message === 'string' ? message : typeof text === 'string' ? text : '';
    return value.trim() || undefined;
  }
  return undefined;
}

/** Client-side route of the PWA: not the API and not a file (no extension). */
export function isAppRoute(url: string): boolean {
  const path = url.split(/[?#]/, 1)[0] ?? '/';
  if (path === '/api' || path.startsWith('/api/')) return false;
  const last = path.slice(path.lastIndexOf('/') + 1);
  return !last.includes('.');
}

export async function buildApp(options: AppOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: options.logger ?? false,
    bodyLimit: BODY_LIMIT,
    // SSE streams never end on their own; close them on shutdown.
    forceCloseConnections: true,
  });
  const store = new OpStore(options.dbPath ?? ':memory:');
  store.ensureDatasetEpoch(ulid());
  app.decorate('store', store);
  app.decorate('hq', new Hq(store, options.hqSeed));
  app.addHook('onClose', async () => store.close());

  app.decorate('importOps', (raw: readonly unknown[]): ServerImportResult => {
    const checked = partitionValidOps(raw, { now: Date.now() });
    const signed = checkSignatures(store, checked.valid);
    // Staff-only ops (decisions, task creation, cancelling) come from HQ or a
    // registered staff device. Without a STAFF_TOKEN (dev) everyone is staff.
    const authorized = options.staffToken
      ? partitionAuthorizedOps(
          signed.valid,
          (id) => id === app.hq.deviceId || store.isStaffDevice(id),
        )
      : { allowed: signed.valid, rejected: [] };
    const valid = authorized.allowed;
    const rejected = [...checked.rejected, ...signed.rejected, ...authorized.rejected];
    const ingest = store.ingest(valid);
    return {
      added: ingest.added.length,
      duplicates: ingest.duplicates.length,
      rejected: rejected.length,
      accepted: valid.map((op) => op.opId),
      rejectedOps: rejected,
    };
  });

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
    const { deviceId, cursor, publicKey, lowData, dataset: held } = parsed.data;
    // Ops and presence from an older data set (before a demo reset) are not
    // taken: the phone drops them when it sees the new `dataset` below.
    const dataset = store.datasetEpoch();
    const stale = Boolean(held && dataset && held !== dataset);
    const volunteerPresence = stale ? undefined : parsed.data.volunteerPresence;
    const rawOps = (request.body as { ops: unknown[] }).ops;
    if (Buffer.byteLength(JSON.stringify(rawOps)) > SYNC_MAX_BATCH_BYTES) {
      return reply.code(413).send({ error: 'ops batch exceeds 32 KB' });
    }

    if (publicKey !== undefined && deviceIdFromPublicKey(publicKey) !== deviceId) {
      return reply.code(400).send({ error: 'deviceId does not match publicKey' });
    }
    if (volunteerPresence) {
      const clock = parseHlc(volunteerPresence.hlc);
      if (
        !publicKey ||
        clock.deviceId !== deviceId ||
        !verifyVolunteerPresence(volunteerPresence, publicKey)
      ) {
        return reply.code(400).send({ error: 'invalid volunteer presence' });
      }
      store.setVolunteerPresence(deviceId, volunteerPresence);
    }
    store.touchDevice(deviceId, publicKey);
    // A device that syncs with the staff token is HQ staff from now on, so its
    // decisions are accepted also when another phone relays them later.
    if (options.staffToken && isStaff(request)) store.markStaffDevice(deviceId);
    const imported = app.importOps(stale ? [] : rawOps);
    if (imported.added > 0) {
      request.log.info({ deviceId, added: imported.added }, 'ops ingested');
    }

    const page = store.opsSince(cursor, pageSize, deviceId);
    // Low data: photos are skipped for good (the cursor moves past them).
    if (lowData) page.ops = page.ops.filter((op) => !isPhotoOp(op));
    const response: SyncResponse = {
      cursor: page.cursor,
      ops: page.ops,
      more: page.more,
      accepted: imported.accepted,
      rejected: imported.rejectedOps,
      ...(volunteerPresence ? { volunteerPresenceHlc: volunteerPresence.hlc } : {}),
    };
    if (dataset) response.dataset = dataset;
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

  const isStaff = (request: FastifyRequest): boolean =>
    !options.staffToken || request.headers['x-staff-token'] === options.staffToken;

  app.get('/api/volunteers', async (request, reply) => {
    if (!isStaff(request)) return reply.code(401).send({ error: 'staff token required' });
    const response: VolunteersResponse = { volunteers: store.volunteerRoster() };
    return response;
  });

  /** Lets the dashboard tell staff whether its key works. */
  app.get('/api/staff', async (request) => ({
    required: Boolean(options.staffToken),
    staff: isStaff(request),
  }));

  /**
   * "Eter" (PLAN.md F5, P2): the announcement as a signed sound packet (≤ 140
   * bytes) that the dashboard plays with ggwave. Public, like the announcement.
   */
  app.get<{ Params: { seq: string } }>('/api/broadcasts/:seq/eter', async (request, reply) => {
    const seq = Number(request.params.seq);
    if (!Number.isInteger(seq) || seq < 1) return reply.code(400).send({ error: 'invalid seq' });
    const broadcast = store.broadcastsSince(seq - 1).find((b) => b.seq === seq);
    if (!broadcast) return reply.code(404).send({ error: 'no such broadcast' });
    const text = announcementText(broadcast.payload);
    if (!text) return reply.code(422).send({ error: 'announcement has no text' });
    const packet = encodeEter({ seq, kind: broadcast.kind, text }, app.hq.keys.secretKey);
    return { seq, packet: toBase64(packet) };
  });

  app.post('/api/broadcast', async (request, reply) => {
    if (!isStaff(request)) return reply.code(401).send({ error: 'staff token required' });
    const parsed = broadcastRequestSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid broadcast' });
    const broadcast = app.hq.broadcast(parsed.data.kind, parsed.data.payload);
    request.log.info({ seq: broadcast.seq, kind: broadcast.kind }, 'broadcast created');
    return reply.code(201).send(broadcast);
  });

  registerEvents(app);
  registerGeocode(app, options.geocode);

  const staticDir = options.staticDir && resolve(options.staticDir);
  const poiPath = options.poiPath ?? (staticDir && resolve(staticDir, 'data/poi.geojson'));
  const resourceBases = poiPath ? loadPoiFile(poiPath) : [];
  app.decorate('verification', createVerificationStore(app, resourceBases));
  if (options.verificationWorker !== false) {
    app.decorate('verificationWorker', startVerificationWorker(app, options.verificationWorker));
  }
  registerVerificationRoutes(app, isStaff);

  const smsSecret = options.smsSecret;
  if (smsSecret) {
    // Own scope: the webhook reads the raw body to check its signature.
    await app.register(async (scope) =>
      registerSmsInbound(scope, {
        secret: smsSecret,
        resources: resourceBases.map((r) => r.id),
        importOps: (ops) => app.importOps(ops),
      }),
    );
  }

  if (staticDir && existsSync(staticDir)) {
    // Files are looked up per request (not only those present at start), so
    // rebuilding the PWA while the server runs serves the new bundle.
    await app.register(fastifyStatic, { root: staticDir });
    // SPA fallback: client-side routes (/sztab, /wolontariusz) get index.html.
    // A missing file (an old hashed bundle after a redeploy) gets a real 404:
    // HTML in place of a script would leave the page blank.
    app.setNotFoundHandler((request, reply) => {
      if (request.method === 'GET' && isAppRoute(request.url)) {
        return reply.sendFile('index.html');
      }
      return reply.code(404).send({ error: 'not found' });
    });
  }

  return app;
}
