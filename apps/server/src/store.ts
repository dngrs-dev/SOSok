/**
 * Server-side op-log on SQLite.
 *
 * - `ops`: append-only, `seq` is the sync cursor, `op_id` is unique so any
 *   channel (HTTP, QR courier, SMS) can deliver duplicates safely.
 * - `entities`: merged records, updated incrementally with `applyOp`.
 * - `devices`: known devices and their public keys.
 * - `broadcasts`: signed staff announcements.
 */
import Database from 'better-sqlite3';
import {
  applyOp,
  type Broadcast,
  type EntityKind,
  type EntityRecord,
  type MergeConflict,
  mergeOp,
  type Op,
  parseHlc,
  type VolunteerEntry,
  type VolunteerPresence,
} from '@sosok/shared';

/** Device ids registered as staff (meta key; avoids a schema migration). */
const META_STAFF_DEVICES = 'staff.devices';
/** Highest broadcast seq ever given out, so seqs keep growing after a reset. */
const META_BROADCAST_SEQ = 'broadcast.lastSeq';
/** Id of the current data set; changes when the demo data is reset. */
const META_DATASET = 'dataset.epoch';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS ops (
  seq         INTEGER PRIMARY KEY AUTOINCREMENT,
  op_id       TEXT NOT NULL UNIQUE,
  hlc         TEXT NOT NULL,
  device_id   TEXT NOT NULL,
  entity      TEXT NOT NULL,
  entity_id   TEXT NOT NULL,
  priority    INTEGER NOT NULL,
  body        TEXT NOT NULL,
  received_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ops_entity ON ops (entity, entity_id);
CREATE INDEX IF NOT EXISTS ops_device ON ops (device_id);

CREATE TABLE IF NOT EXISTS entities (
  entity      TEXT NOT NULL,
  entity_id   TEXT NOT NULL,
  record      TEXT NOT NULL,
  updated_hlc TEXT NOT NULL,
  PRIMARY KEY (entity, entity_id)
);

CREATE TABLE IF NOT EXISTS devices (
  device_id  TEXT PRIMARY KEY,
  public_key TEXT,
  first_seen INTEGER NOT NULL,
  last_seen  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS volunteer_presence (
  device_id TEXT PRIMARY KEY,
  hlc       TEXT NOT NULL,
  available INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS broadcasts (
  seq        INTEGER PRIMARY KEY AUTOINCREMENT,
  id         TEXT NOT NULL UNIQUE,
  kind       TEXT NOT NULL,
  payload    TEXT NOT NULL,
  sig        TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
`;

export interface IngestResult {
  /** Ops stored for the first time, in input order. */
  added: Op[];
  /** opIds that were already known. */
  duplicates: string[];
  /** LWW conflicts detected while merging (for the conflicts demo). */
  conflicts: MergeConflict[];
}

export interface OpsPage {
  ops: Op[];
  cursor: number;
  more: boolean;
}

export type OpsAddedListener = (ops: Op[]) => void;
export type BroadcastListener = (broadcast: Broadcast) => void;

export class OpStore {
  readonly db: Database.Database;
  private readonly listeners = new Set<OpsAddedListener>();
  private readonly broadcastListeners = new Set<BroadcastListener>();

  constructor(path = ':memory:') {
    this.db = new Database(path);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('synchronous = NORMAL');
    this.db.exec(SCHEMA);
    this.migrate();
  }

  /** Columns added after the first release; `CREATE TABLE IF NOT EXISTS` skips them. */
  private migrate(): void {
    const columns = new Set(
      (this.db.prepare('PRAGMA table_info(volunteer_presence)').all() as { name: string }[]).map(
        (c) => c.name,
      ),
    );
    for (const [name, type] of [
      ['lat', 'REAL'],
      ['lon', 'REAL'],
      ['name', 'TEXT'],
    ] as const) {
      if (!columns.has(name))
        this.db.exec(`ALTER TABLE volunteer_presence ADD COLUMN ${name} ${type}`);
    }
  }

  setVolunteerPresence(deviceId: string, presence: VolunteerPresence): void {
    this.db
      .prepare(
        `INSERT INTO volunteer_presence (device_id, hlc, available, lat, lon, name)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(device_id) DO UPDATE SET hlc = excluded.hlc, available = excluded.available,
         lat = excluded.lat, lon = excluded.lon, name = excluded.name
       WHERE excluded.hlc > volunteer_presence.hlc`,
      )
      .run(
        deviceId,
        presence.hlc,
        Number(presence.available),
        presence.lat ?? null,
        presence.lon ?? null,
        presence.name ?? null,
      );
  }

  /** Available volunteers with their name and approximate position, for HQ. */
  volunteerRoster(): VolunteerEntry[] {
    const rows = this.db
      .prepare(
        `SELECT device_id, hlc, lat, lon, name FROM volunteer_presence
         WHERE available = 1 ORDER BY device_id`,
      )
      .all() as {
      device_id: string;
      hlc: string;
      lat: number | null;
      lon: number | null;
      name: string | null;
    }[];
    return rows.map((row) => ({
      deviceId: row.device_id,
      at: parseHlc(row.hlc).wall,
      ...(row.name ? { name: row.name } : {}),
      ...(row.lat !== null && row.lon !== null ? { lat: row.lat, lon: row.lon } : {}),
    }));
  }

  availableVolunteers(): string[] {
    return this.db
      .prepare('SELECT device_id FROM volunteer_presence WHERE available = 1 ORDER BY device_id')
      .pluck()
      .all() as string[];
  }

  close(): void {
    this.db.close();
  }

  /** Called after every ingest that stored new ops (e.g. verification worker). */
  onOpsAdded(listener: OpsAddedListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onBroadcastAdded(listener: BroadcastListener): () => void {
    this.broadcastListeners.add(listener);
    return () => this.broadcastListeners.delete(listener);
  }

  /**
   * Store ops (already validated) and merge them into entities. Idempotent:
   * known opIds are skipped. Runs in one transaction.
   */
  ingest(ops: readonly Op[], now = Date.now()): IngestResult {
    const insert = this.db.prepare(
      `INSERT OR IGNORE INTO ops (op_id, hlc, device_id, entity, entity_id, priority, body, received_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const result: IngestResult = { added: [], duplicates: [], conflicts: [] };
    const dirty = new Map<string, EntityRecord>();

    this.db.transaction(() => {
      for (const op of ops) {
        const info = insert.run(
          op.opId,
          op.hlc,
          op.deviceId,
          op.entity,
          op.entityId,
          op.priority,
          JSON.stringify(op),
          now,
        );
        if (info.changes === 0) {
          result.duplicates.push(op.opId);
          continue;
        }
        result.added.push(op);
        const key = `${op.entity}/${op.entityId}`;
        const current = dirty.get(key) ?? this.getRecord(op.entity, op.entityId);
        const merged = mergeOp(current, op);
        result.conflicts.push(...merged.conflicts);
        dirty.set(key, merged.record);
      }
      const upsert = this.db.prepare(
        `INSERT INTO entities (entity, entity_id, record, updated_hlc) VALUES (?, ?, ?, ?)
         ON CONFLICT (entity, entity_id) DO UPDATE SET record = excluded.record, updated_hlc = excluded.updated_hlc`,
      );
      for (const record of dirty.values()) {
        upsert.run(record.entity, record.id, JSON.stringify(record), record.updatedHlc);
      }
    })();

    if (result.added.length > 0) {
      for (const listener of this.listeners) listener(result.added);
    }
    return result;
  }

  /**
   * Ops after `cursor`, oldest first. Ops authored by `excludeDeviceId` are
   * skipped (the device already has them) but the cursor still moves past them.
   */
  opsSince(cursor: number, limit: number, excludeDeviceId?: string): OpsPage {
    const rows = this.db
      .prepare(`SELECT seq, body FROM ops WHERE seq > ? AND device_id != ? ORDER BY seq LIMIT ?`)
      .all(cursor, excludeDeviceId ?? '', limit + 1) as { seq: number; body: string }[];
    const more = rows.length > limit;
    const page = more ? rows.slice(0, limit) : rows;
    const last = page.at(-1)?.seq;
    const next = more ? (last ?? cursor) : Math.max(cursor, this.maxSeq());
    return { ops: page.map((r) => JSON.parse(r.body) as Op), cursor: next, more };
  }

  maxSeq(): number {
    const row = this.db.prepare('SELECT MAX(seq) AS seq FROM ops').get() as { seq: number | null };
    return row.seq ?? 0;
  }

  countOps(): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM ops').get() as { n: number }).n;
  }

  getRecord(entity: EntityKind, id: string): EntityRecord | undefined {
    const row = this.db
      .prepare('SELECT record FROM entities WHERE entity = ? AND entity_id = ?')
      .get(entity, id) as { record: string } | undefined;
    return row ? (JSON.parse(row.record) as EntityRecord) : undefined;
  }

  listRecords(entity: EntityKind): EntityRecord[] {
    const rows = this.db
      .prepare('SELECT record FROM entities WHERE entity = ? ORDER BY entity_id')
      .all(entity) as { record: string }[];
    return rows.map((r) => JSON.parse(r.record) as EntityRecord);
  }

  /**
   * Demo reset: forget every op, record, announcement and volunteer, and start
   * a new data set. Op and broadcast seqs keep growing (phones' cursors stay
   * valid), and the HQ key, staff devices and device keys are kept. Phones
   * see the new `dataset` id in their next sync and clear their own copy.
   */
  resetData(epoch: string): void {
    this.db.transaction(() => {
      const row = this.db.prepare('SELECT MAX(seq) AS seq FROM broadcasts').get() as {
        seq: number | null;
      };
      const lastBroadcast = Math.max(row.seq ?? 0, this.getMeta<number>(META_BROADCAST_SEQ) ?? 0);
      this.db.exec(
        'DELETE FROM ops; DELETE FROM entities; DELETE FROM broadcasts; DELETE FROM volunteer_presence;',
      );
      this.db.prepare("DELETE FROM meta WHERE key = 'verification.demoSignals'").run();
      this.setMeta(META_BROADCAST_SEQ, lastBroadcast);
      this.setMeta(META_DATASET, epoch);
    })();
  }

  /** Id of the current data set (set at first start or by a demo reset), if any. */
  datasetEpoch(): string | undefined {
    return this.getMeta<string>(META_DATASET);
  }

  /**
   * Gives a database without a data set id one. A server that lost its
   * database (a host without a disk, a deleted file) then starts a new data
   * set, and phones that synced with the old one drop their copy and download
   * again instead of waiting for op numbers the new database will not reach.
   */
  ensureDatasetEpoch(epoch: string): string {
    const current = this.datasetEpoch();
    if (current) return current;
    this.setMeta(META_DATASET, epoch);
    return epoch;
  }

  /** Rebuild `entities` from the op-log (e.g. after changing merge rules). */
  rebuildEntities(): void {
    const rows = this.db.prepare('SELECT body FROM ops ORDER BY seq').all() as { body: string }[];
    const records = new Map<string, EntityRecord>();
    for (const { body } of rows) {
      const op = JSON.parse(body) as Op;
      const key = `${op.entity}/${op.entityId}`;
      records.set(key, applyOp(records.get(key), op));
    }
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM entities').run();
      const insert = this.db.prepare(
        'INSERT INTO entities (entity, entity_id, record, updated_hlc) VALUES (?, ?, ?, ?)',
      );
      for (const r of records.values()) insert.run(r.entity, r.id, JSON.stringify(r), r.updatedHlc);
    })();
  }

  touchDevice(deviceId: string, publicKey: string | undefined, now = Date.now()): void {
    this.db
      .prepare(
        `INSERT INTO devices (device_id, public_key, first_seen, last_seen) VALUES (?, ?, ?, ?)
         ON CONFLICT (device_id) DO UPDATE SET
           last_seen = excluded.last_seen,
           public_key = COALESCE(devices.public_key, excluded.public_key)`,
      )
      .run(deviceId, publicKey ?? null, now, now);
  }

  /** Registers a device that synced with the staff token (HQ laptop, staff phone). */
  markStaffDevice(deviceId: string): void {
    const staff = new Set(this.getMeta<string[]>(META_STAFF_DEVICES) ?? []);
    if (staff.has(deviceId)) return;
    staff.add(deviceId);
    this.setMeta(META_STAFF_DEVICES, [...staff]);
  }

  isStaffDevice(deviceId: string): boolean {
    return (this.getMeta<string[]>(META_STAFF_DEVICES) ?? []).includes(deviceId);
  }

  getDevicePublicKey(deviceId: string): string | undefined {
    const row = this.db
      .prepare('SELECT public_key FROM devices WHERE device_id = ?')
      .get(deviceId) as { public_key: string | null } | undefined;
    return row?.public_key ?? undefined;
  }

  getMeta<T>(key: string): T | undefined {
    const row = this.db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as
      { value: string } | undefined;
    return row ? (JSON.parse(row.value) as T) : undefined;
  }

  setMeta(key: string, value: unknown): void {
    this.db
      .prepare(
        'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
      )
      .run(key, JSON.stringify(value));
  }

  /**
   * Store a broadcast. `build` receives the next seq, so the signature can
   * cover it; both happen in one transaction.
   */
  addBroadcast(build: (seq: number) => Broadcast, now = Date.now()): Broadcast {
    const broadcast = this.db.transaction(() => {
      const row = this.db.prepare('SELECT MAX(seq) AS seq FROM broadcasts').get() as {
        seq: number | null;
      };
      const last = Math.max(row.seq ?? 0, this.getMeta<number>(META_BROADCAST_SEQ) ?? 0);
      const b = build(last + 1);
      this.setMeta(META_BROADCAST_SEQ, b.seq);
      this.db
        .prepare(
          'INSERT INTO broadcasts (seq, id, kind, payload, sig, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .run(b.seq, b.id, b.kind, JSON.stringify(b.payload ?? null), b.sig, now);
      return b;
    })();
    for (const listener of this.broadcastListeners) listener(broadcast);
    return broadcast;
  }

  broadcastsSince(seq: number): Broadcast[] {
    const rows = this.db
      .prepare('SELECT seq, id, kind, payload, sig FROM broadcasts WHERE seq > ? ORDER BY seq')
      .all(seq) as {
      seq: number;
      id: string;
      kind: Broadcast['kind'];
      payload: string;
      sig: string;
    }[];
    return rows.map((r) => ({ ...r, payload: JSON.parse(r.payload) as unknown }));
  }
}
