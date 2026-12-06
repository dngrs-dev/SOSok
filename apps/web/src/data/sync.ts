/**
 * Sync engine: moves ops between the outbox and the HQ server over HTTP.
 *
 * - Connectivity: `navigator.onLine` + the sync request itself; after a
 *   failure, `/api/health` is pinged with exponential backoff.
 * - Outbox drained by priority (SOS first) in batches ≤ 32 KB, gzip-compressed.
 * - Delta download by server cursor, paginated (`more`).
 * - Idempotent: a lost response just means the batch is sent again.
 */
import {
  backoffDelay,
  isPhotoOp,
  type Op,
  SYNC_MAX_BATCH_BYTES,
  type SyncRequest,
  type VolunteerPresence,
  type SyncResponse,
  syncResponseSchema,
  takeBatch,
} from '@sosok/shared';
import { gzipSync } from 'fflate';
import { META_VOLUNTEER_ACK, META_VOLUNTEER_PRESENCE, type DataCore } from './core.js';

export type Connection = 'online' | 'offline' | 'syncing';

export interface SyncStatus {
  connection: Connection;
  /** Ops waiting in the outbox. */
  queued: number;
  /** Epoch ms of the last successful sync. */
  lastSyncAt?: number;
  lastError?: string;
  /** Hidden test switch: the engine behaves as if there were no network. */
  testOffline?: boolean;
}

export interface SyncEngineOptions {
  /** Server origin, '' = same origin as the PWA. */
  baseUrl?: string;
  /** Pull interval while online, ms (raise it in battery saver mode). */
  intervalMs?: number;
  fetch?: typeof fetch;
  /** Compress request bodies larger than this (bytes). */
  gzipThreshold?: number;
  /** Max round trips per sync run (guards against endless paging). */
  maxRounds?: number;
  /**
   * Listen to `/api/events` (SSE) and sync as soon as the server has news.
   * Turn off in battery saver mode. Default: on where EventSource exists.
   */
  live?: boolean;
  /** EventSource constructor (injectable for tests). */
  eventSource?: (url: string) => LiveSource;
  /**
   * The server greets every stream with `hello`. If it does not arrive in
   * this time, a proxy is buffering the stream (e.g. Cloudflare quick
   * tunnels do not pass SSE) and the engine polls every
   * `bufferedPollMs` instead of `intervalMs`.
   */
  liveTimeoutMs?: number;
  bufferedPollMs?: number;
}

/** The subset of `EventSource` the engine uses. */
export interface LiveSource {
  addEventListener(type: string, listener: (event: { data: string }) => void): void;
  close(): void;
}

type Listener = (status: SyncStatus) => void;

const META_CURSOR = 'sync.cursor';
const META_LAST_SYNC = 'sync.lastSyncAt';
/** Data set id the server gave last; a new one means the demo data was reset. */
const META_DATASET = 'sync.dataset';
/** Remembered outside IndexedDB, because the reset clears every `sync.*` key. */
const DATASET_STORAGE_KEY = 'sosok.dataset';

class HttpError extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
  }
}

export class SyncEngine {
  private status: SyncStatus = { connection: 'offline', queued: 0 };
  private readonly listeners = new Set<Listener>();
  private timer?: ReturnType<typeof setTimeout>;
  private running?: Promise<void>;
  private failures = 0;
  private started = false;
  private live?: LiveSource;
  /** Live stream opened but its `hello` never came: a proxy buffers it. */
  private liveBuffered = false;
  /** Sent as `x-staff-token` by HQ dashboards, so staff decisions are accepted. */
  private staffToken?: string;
  /** Photos (priority 3) leave only when this allows it (PLAN.md F4, F9). */
  private photosAllowed: () => boolean = () => true;
  /** "Low data": ask the server to leave other people's photos out. */
  private lowData = false;
  /** Battery saver: local changes wait for the next batch, SOS still goes at once. */
  private batchUploads = false;
  private liveTimer?: ReturnType<typeof setTimeout>;
  private readonly opts: Required<Omit<SyncEngineOptions, 'fetch' | 'eventSource'>> & {
    fetch: typeof fetch;
    eventSource?: (url: string) => LiveSource;
  };

  constructor(
    private readonly core: DataCore,
    options: SyncEngineOptions = {},
  ) {
    this.opts = {
      baseUrl: options.baseUrl ?? '',
      intervalMs: options.intervalMs ?? 15_000,
      fetch: options.fetch ?? ((...args) => globalThis.fetch(...args)),
      gzipThreshold: options.gzipThreshold ?? 1024,
      maxRounds: options.maxRounds ?? 50,
      live: options.live ?? true,
      liveTimeoutMs: options.liveTimeoutMs ?? 5_000,
      bufferedPollMs: options.bufferedPollMs ?? 5_000,
      eventSource:
        options.eventSource ??
        (typeof EventSource !== 'undefined' ? (url) => new EventSource(url) : undefined),
    };
  }

  getStatus(): SyncStatus {
    return this.status;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private setStatus(patch: Partial<SyncStatus>): void {
    this.status = { ...this.status, ...patch };
    for (const l of this.listeners) l(this.status);
  }

  /** Photo upload policy, e.g. not in "Low data" mode or on a slow connection. */
  setPhotoPolicy(allowed: () => boolean, lowData: boolean): void {
    this.photosAllowed = allowed;
    this.lowData = lowData;
  }

  /** Battery saver (PLAN.md F9): batch uploads every interval; SOS is never held. */
  setBatchUploads(enabled: boolean): void {
    this.batchUploads = enabled;
  }

  /** HQ dashboard: authenticate this device as staff on every sync. */
  setStaffToken(token: string | undefined): void {
    this.staffToken = token || undefined;
  }

  /** Change the pull interval (e.g. battery saver mode). */
  setInterval(ms: number): void {
    this.opts.intervalMs = ms;
    if (this.started) this.schedule(this.pollInterval());
  }

  /**
   * Interval between pulls while online: the configured one, or a short one
   * when live updates are wanted but a proxy swallows them.
   */
  pollInterval(): number {
    const { intervalMs, bufferedPollMs, live } = this.opts;
    return live && this.liveBuffered ? Math.min(intervalMs, bufferedPollMs) : intervalMs;
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.onOnline);
      window.addEventListener('offline', this.onOffline);
    }
    void this.refreshQueued();
    void this.syncNow();
  }

  stop(): void {
    this.started = false;
    clearTimeout(this.timer);
    this.closeLive();
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.onOnline);
      window.removeEventListener('offline', this.onOffline);
    }
  }

  /**
   * Hidden test mode: act as if the phone had no network, without turning
   * the network off (PLAN.md F1 demo of the offline flow). Not persisted, so
   * a reload always brings the real connection back.
   */
  setTestOffline(on: boolean): void {
    if (this.status.testOffline === on) return;
    if (on) {
      clearTimeout(this.timer);
      this.closeLive();
      this.setStatus({ connection: 'offline', testOffline: true });
      return;
    }
    this.failures = 0;
    this.setStatus({ testOffline: false });
    void this.syncNow();
  }

  private readonly onOnline = () => {
    if (this.status.testOffline) return;
    this.failures = 0;
    void this.syncNow();
  };

  private readonly onOffline = () => {
    this.closeLive();
    this.setStatus({ connection: 'offline' });
  };

  /** Turn live (SSE) updates on/off, e.g. off in battery saver mode. */
  setLive(enabled: boolean): void {
    this.opts.live = enabled;
    if (!enabled) this.closeLive();
    else if (this.started && this.status.connection !== 'offline') this.openLive();
  }

  private openLive(): void {
    if (this.status.testOffline) return;
    if (this.live || !this.started || !this.opts.live || !this.opts.eventSource) return;
    const source = this.opts.eventSource(`${this.opts.baseUrl}/api/events`);
    const onHint = (event: { data: string }) => {
      void (async () => {
        const { cursor } = JSON.parse(event.data) as { cursor?: number };
        const local = (await this.core.db.getMeta<number>(META_CURSOR)) ?? 0;
        if (cursor === undefined || cursor > local) void this.syncNow();
      })().catch(() => undefined);
    };
    source.addEventListener('hello', () => {
      clearTimeout(this.liveTimer);
      if (this.liveBuffered) {
        this.liveBuffered = false;
        this.schedule(this.pollInterval());
      }
    });
    clearTimeout(this.liveTimer);
    this.liveTimer = setTimeout(() => {
      if (this.live !== source || this.liveBuffered) return;
      this.liveBuffered = true;
      this.schedule(this.pollInterval());
    }, this.opts.liveTimeoutMs);
    source.addEventListener('ops', onHint);
    source.addEventListener('broadcast', onHint);
    // EventSource reconnects by itself; repeated errors just mean offline.
    source.addEventListener('error', () => undefined);
    this.live = source;
  }

  private closeLive(): void {
    clearTimeout(this.liveTimer);
    this.live?.close();
    this.live = undefined;
  }

  private schedule(ms: number): void {
    clearTimeout(this.timer);
    if (!this.started) return;
    this.timer = setTimeout(() => void this.syncNow(), ms);
  }

  async refreshQueued(): Promise<number> {
    await this.core.init();
    // Photos are extras: they are not counted as "waiting to be sent".
    const keys = await this.core.db.outbox.toCollection().primaryKeys();
    const rows = await this.core.db.oplog.bulkGet(keys);
    const queued = rows.filter((op) => op && !isPhotoOp(op)).length;
    this.setStatus({ queued });
    return queued;
  }

  /** Sync soon if the engine is running (after a local change). */
  nudge(): void {
    if (!this.started) return;
    void this.refreshQueued();
    if (!this.batchUploads) {
      void this.syncNow();
      return;
    }
    // Battery saver: only an SOS / threat to life (priority 0) leaves at once.
    void this.hasUrgent().then((urgent) => {
      if (urgent) void this.syncNow();
    });
  }

  private async hasUrgent(): Promise<boolean> {
    const first = await this.core.db.outbox.orderBy('[priority+hlc]').first();
    return first?.priority === 0;
  }

  /** Run one sync now (coalesces concurrent calls). Never throws. */
  syncNow(): Promise<void> {
    this.running ??= this.run().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  private isBrowserOffline(): boolean {
    if (this.status.testOffline) return true;
    return typeof navigator !== 'undefined' && navigator.onLine === false;
  }

  private async run(): Promise<void> {
    await this.core.init();
    if (this.isBrowserOffline()) {
      this.setStatus({ connection: 'offline' });
      return; // the `online` event restarts us
    }
    try {
      if (this.failures > 0) await this.ping();
      this.setStatus({ connection: 'syncing' });
      await this.exchange();
      await this.pullBroadcasts();
      this.failures = 0;
      const lastSyncAt = Date.now();
      await this.core.db.setMeta(META_LAST_SYNC, lastSyncAt);
      // Test offline was switched on while this run was in flight.
      if (this.status.testOffline) return this.setStatus({ connection: 'offline' });
      this.setStatus({ connection: 'online', lastSyncAt, lastError: undefined });
      this.openLive();
      this.schedule(this.pollInterval());
    } catch (err) {
      this.failures += 1;
      this.setStatus({ connection: 'offline', lastError: String((err as Error).message ?? err) });
      this.schedule(backoffDelay(this.failures, { maxMs: Math.max(60_000, this.opts.intervalMs) }));
    } finally {
      await this.refreshQueued();
    }
  }

  private async ping(): Promise<void> {
    const res = await this.opts.fetch(`${this.opts.baseUrl}/api/health`, { cache: 'no-store' });
    if (!res.ok) throw new HttpError(res.status);
  }

  /** Upload the outbox and download deltas until both are drained. */
  private async exchange(): Promise<void> {
    const { db } = this.core;
    let cursor = (await db.getMeta<number>(META_CURSOR)) ?? 0;
    for (let round = 0; round < this.opts.maxRounds; round++) {
      const batch = await this.nextBatch();
      const presence = await db.getMeta<VolunteerPresence>(META_VOLUNTEER_PRESENCE);
      const ack = await db.getMeta<string>(META_VOLUNTEER_ACK);
      const pendingPresence = presence && presence.hlc !== ack ? presence : undefined;
      const request: SyncRequest = {
        deviceId: this.core.deviceId,
        cursor,
        ops: batch,
        publicKey: this.core.publicKey,
        ...(pendingPresence ? { volunteerPresence: pendingPresence } : {}),
        ...(this.lowData ? { lowData: true } : {}),
      };
      const dataset = (await db.getMeta<string>(META_DATASET)) ?? readStoredDataset();
      if (dataset) request.dataset = dataset;
      let response: SyncResponse;
      try {
        response = await this.post(request);
      } catch (err) {
        // A single op the server will never take (too large) must not block the queue.
        if (err instanceof HttpError && err.status === 413 && batch.length === 1) {
          await this.core.applyOps(
            [],
            'net',
            batch.map((op) => op.opId),
          );
          await db.setMeta('sync.lastRejected', [{ opId: batch[0]!.opId, reason: 'too large' }]);
          continue;
        }
        throw err;
      }

      if (response.dataset && (await this.switchedDataset(response.dataset))) {
        // Start over: this device's copy belongs to the old data set.
        cursor = 0;
        continue;
      }
      if (pendingPresence && response.volunteerPresenceHlc === pendingPresence.hlc) {
        await db.setMeta(META_VOLUNTEER_ACK, pendingPresence.hlc);
      }
      const done = [...response.accepted, ...response.rejected.map((r) => r.opId)];
      await this.core.applyOps(response.ops, 'net', done);
      if (response.rejected.length > 0) {
        await db.setMeta('sync.lastRejected', response.rejected);
      }
      cursor = response.cursor;
      await db.setMeta(META_CURSOR, cursor);
      await this.refreshQueued();

      const outboxLeft = (await db.outbox.count()) > 0;
      if (!response.more && (!outboxLeft || batch.length === 0)) return;
    }
  }

  /**
   * True when the server now has another data set than the one this device
   * holds: the local copy is dropped. The first id seen is only remembered.
   */
  private async switchedDataset(dataset: string): Promise<boolean> {
    const { db } = this.core;
    const held = await db.getMeta<string>(META_DATASET);
    const known = held ?? readStoredDataset();
    if (known === dataset) {
      if (held !== dataset) await db.setMeta(META_DATASET, dataset);
      return false;
    }
    if (known !== undefined) {
      await this.core.resetLocalData();
      forgetDemoState();
    }
    await db.setMeta(META_DATASET, dataset);
    storeDataset(dataset);
    return known !== undefined;
  }

  /** Pin the HQ key on first contact, then fetch new signed broadcasts. */
  private async pullBroadcasts(): Promise<void> {
    if (!(await this.core.getHq())) {
      const res = await this.opts.fetch(`${this.opts.baseUrl}/api/hq`);
      if (!res.ok) return;
      const info = (await res.json()) as { deviceId?: unknown; publicKey?: unknown };
      if (typeof info.deviceId !== 'string' || typeof info.publicKey !== 'string') return;
      await this.core.pinHq({ deviceId: info.deviceId, publicKey: info.publicKey });
    }
    const since = await this.core.lastBroadcastSeq();
    const res = await this.opts.fetch(`${this.opts.baseUrl}/api/broadcasts?since=${since}`);
    if (!res.ok) return;
    const body = (await res.json()) as { broadcasts?: unknown[] };
    for (const b of body.broadcasts ?? []) await this.core.importBroadcast(b, 'net');
  }

  private async nextBatch(): Promise<Op[]> {
    const { db } = this.core;
    // The outbox index is ordered by priority, then HLC: read the head only.
    const head = await db.outbox.orderBy('[priority+hlc]').limit(500).primaryKeys();
    const rows = await db.oplog.bulkGet(head);
    const ops = rows
      .filter((r): r is NonNullable<typeof r> => r !== undefined)
      .map(({ receivedAt: _r, source: _s, ...op }) => op as Op);
    // Held photos wait in the outbox until the connection allows them.
    const allowed = this.photosAllowed() ? ops : ops.filter((op) => !isPhotoOp(op));
    return takeBatch(allowed, SYNC_MAX_BATCH_BYTES);
  }

  private async post(request: SyncRequest): Promise<SyncResponse> {
    const json = JSON.stringify(request);
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (this.staffToken) headers['x-staff-token'] = this.staffToken;
    let body: BodyInit = json;
    if (json.length > this.opts.gzipThreshold) {
      body = gzipSync(new TextEncoder().encode(json)) as Uint8Array<ArrayBuffer>;
      headers['content-encoding'] = 'gzip';
    }
    const res = await this.opts.fetch(`${this.opts.baseUrl}/api/sync`, {
      method: 'POST',
      headers,
      body,
    });
    if (!res.ok) throw new HttpError(res.status);
    const parsed = syncResponseSchema.safeParse(await res.json());
    if (!parsed.success) throw new Error('invalid sync response');
    return parsed.data as SyncResponse;
  }
}

function readStoredDataset(): string | undefined {
  try {
    return globalThis.localStorage?.getItem(DATASET_STORAGE_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

function storeDataset(dataset: string): void {
  try {
    globalThis.localStorage?.setItem(DATASET_STORAGE_KEY, dataset);
  } catch {
    // Private mode: the id is still kept in IndexedDB.
  }
}

/** Banner dismissals and cached demo scores belong to the old data set. */
function forgetDemoState(): void {
  try {
    globalThis.localStorage?.removeItem('sosok.dismissedBroadcasts');
    globalThis.localStorage?.removeItem('sosok.demoSignals');
  } catch {
    // Nothing to forget.
  }
}
