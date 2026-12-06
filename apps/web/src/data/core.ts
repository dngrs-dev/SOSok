/**
 * DataCore: everything the app does with data goes through here.
 *
 * Local-first: actions write ops to IndexedDB, merge them into entities and
 * queue them in the outbox. The sync engine and the QR/SMS/sound channels
 * move ops between devices; `importOps` merges whatever arrives.
 */
import {
  type Broadcast,
  broadcastSchema,
  type Channel,
  type DeviceKeys,
  deviceIdFromPublicKey,
  generateDeviceKeys,
  HlcClock,
  type ImportResult,
  type Incident,
  type IncidentStatus,
  incidentDecisionOp,
  incidentVoteOp,
  isStaffOnlyOp,
  mergeOp,
  type MergeConflict,
  occupancyOp,
  type Op,
  type OpContext,
  opsMissingFor,
  type PeerVector,
  partitionAuthorizedOps,
  partitionValidOps,
  peerVectorOf,
  projectEntity,
  putOp,
  recordKey,
  type Report,
  type ReportCategory,
  reportOp,
  reportPhotoOp,
  type Resource,
  type ResourceStatus,
  resourceStatusOps,
  type Severity,
  decodeEter,
  type EterMessage,
  signOp,
  signVolunteerPresence,
  cleanVolunteerName,
  roundVolunteerCoord,
  shouldSendVolunteerLocation,
  parseHlc,
  type VolunteerPresence,
  type Task,
  taskStateOps,
  verifyBroadcast,
  verifyOp,
  type VoteKind,
} from '@sosok/shared';
import { ulid } from 'ulid';
import { hideReport, readMyReportStates, saveReportTransitions } from './myReports.js';
import { type OpSource, type RecordRow, SosokDB } from './db.js';

/** Keep this many recent conflicts for the demo screen. */
const MAX_CONFLICTS = 100;
const META_SEED = 'seed.fingerprint';
export const META_VOLUNTEER_PRESENCE = 'volunteer.presence';
export const META_VOLUNTEER_ACK = 'volunteer.ack';

/** Cheap FNV-1a hash of the seeded base resources (changes when poi.geojson does). */
export function seedFingerprint(resources: readonly Resource[]): string {
  let h = 2166136261;
  const text = JSON.stringify(resources);
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `${resources.length}:${(h >>> 0).toString(36)}`;
}

export interface Identity extends DeviceKeys {
  deviceId: string;
}

export interface NewReport {
  category: ReportCategory;
  severity: Severity;
  lat: number;
  lon: number;
  accuracyM?: number;
  text?: string;
  resourceId?: string;
  resourceStatus?: ResourceStatus;
  photoThumb?: string;
  /** Where the author stood, when the event was marked elsewhere on the map. */
  authorLat?: number;
  authorLon?: number;
  /** A volunteer confirms the resource status on site (not stored in the report). */
  onSite?: boolean;
}

export interface NewTask {
  title: string;
  priority: number;
  incidentId?: string;
  resourceId?: string;
  assigneeDeviceId?: string;
}

export interface ApplyResult extends ImportResult {
  conflicts: MergeConflict[];
}

/** HQ identity pinned on first contact (trust on first use). */
export interface HqInfo {
  deviceId: string;
  publicKey: string;
}

export type ChangeListener = (result: ApplyResult, source: OpSource) => void;

export class DataCore {
  readonly db: SosokDB;
  private readonly listeners = new Set<ChangeListener>();
  private identity?: Identity;
  private clock?: HlcClock;
  private ready?: Promise<void>;

  constructor(
    db: SosokDB = new SosokDB(),
    private readonly now: () => number = Date.now,
  ) {
    this.db = db;
  }

  /** Open the DB and load (or create) the device identity. Idempotent. */
  init(): Promise<void> {
    this.ready ??= (async () => {
      await this.db.open();
      let identity = await this.db.getMeta<Identity>('identity');
      if (!identity) {
        const keys = generateDeviceKeys();
        identity = { ...keys, deviceId: deviceIdFromPublicKey(keys.publicKey) };
        await this.db.setMeta('identity', identity);
      }
      this.identity = identity;
      const last = await this.db.getMeta<string>('hlc');
      this.clock = new HlcClock(identity.deviceId, last, this.now);
    })();
    return this.ready;
  }

  /**
   * Run the read of a live query (`useLiveQuery`). Never `await core.init()`
   * inside a live query: awaiting a promise Dexie did not create there makes
   * it lose track of what the query read, so the query never re-runs (the
   * screen freezes on its first result). Dexie opens the DB on the first read
   * by itself; init (device identity) is started outside the query, from a
   * macrotask, because writes are refused inside a live query.
   */
  liveQuery<T>(read: (db: SosokDB) => Promise<T>): Promise<T> {
    if (!this.ready) setTimeout(() => void this.init(), 0);
    return read(this.db);
  }

  /** This device's id inside a live query (tracked, so it updates once init stored it). */
  async liveDeviceId(): Promise<string | undefined> {
    // Always read through Dexie: awaiting a plain (non-Dexie) promise inside a
    // live query drops its dependency tracking, so later reads in the same
    // querier would stop triggering re-renders.
    const row = await this.db.meta.get('identity');
    return (row?.value as Identity | undefined)?.deviceId;
  }

  get deviceId(): string {
    return this.requireIdentity().deviceId;
  }

  get publicKey(): string {
    return this.requireIdentity().publicKey;
  }

  private requireIdentity(): Identity {
    if (!this.identity) throw new Error('DataCore.init() has not finished');
    return this.identity;
  }

  private opContext(): OpContext {
    const clock = this.clock;
    if (!clock) throw new Error('DataCore.init() has not finished');
    return { deviceId: this.deviceId, nextHlc: () => clock.next() };
  }

  /** Called after ops were stored (e.g. to trigger a sync). */
  onChange(listener: ChangeListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // -------------------------------------------------------------------------
  // Merge pipeline
  // -------------------------------------------------------------------------

  /**
   * Store and merge ops in one transaction. Known opIds are skipped, so any
   * channel can deliver duplicates. Ops from anywhere but the server go to
   * the outbox, so a phone acting as a courier forwards them to HQ.
   */
  async applyOps(
    ops: readonly Op[],
    source: OpSource,
    acknowledged: readonly string[] = [],
  ): Promise<ApplyResult> {
    await this.init();
    const result: ApplyResult = { added: 0, duplicates: 0, rejected: 0, conflicts: [] };
    if (ops.length === 0 && acknowledged.length === 0) return result;
    const db = this.db;
    const now = this.now();

    await db.transaction('rw', db.mergeTables, async () => {
      const unique = [...new Map(ops.map((op) => [op.opId, op])).values()];
      result.duplicates += ops.length - unique.length;
      const known = await db.oplog.bulkGet(unique.map((op) => op.opId));
      const fresh = unique.filter((_, i) => !known[i]);
      result.duplicates += unique.length - fresh.length;
      const trackProgress =
        acknowledged.length > 0 ||
        fresh.some(
          (op) => op.entity === 'report' || op.entity === 'incident' || op.entity === 'task',
        );
      const before = trackProgress ? await readMyReportStates(db, this.deviceId) : [];
      if (acknowledged.length > 0) await db.outbox.bulkDelete([...acknowledged]);
      if (fresh.length === 0) {
        if (trackProgress) {
          await saveReportTransitions(db, before, await readMyReportStates(db, this.deviceId), now);
        }
        return;
      }

      await db.oplog.bulkAdd(fresh.map((op) => ({ ...op, receivedAt: now, source })));
      if (source !== 'net') {
        await db.outbox.bulkPut(
          fresh.map((op) => ({ opId: op.opId, priority: op.priority, hlc: op.hlc, attempts: 0 })),
        );
      }
      if (source !== 'local') {
        for (const op of fresh) this.clock?.receive(op.hlc);
      }

      const keys = [...new Set(fresh.map((op) => recordKey(op.entity, op.entityId)))];
      const stored = await db.records.bulkGet(keys);
      const records = new Map<string, RecordRow | undefined>(keys.map((k, i) => [k, stored[i]]));
      for (const op of fresh) {
        const key = recordKey(op.entity, op.entityId);
        const merged = mergeOp(records.get(key), op);
        records.set(key, { ...merged.record, key });
        result.conflicts.push(...merged.conflicts);
      }
      const rows = [...records.values()].filter((r): r is RecordRow => r !== undefined);
      await db.records.bulkPut(rows);
      await this.projectRecords(rows);
      if (trackProgress) {
        await saveReportTransitions(db, before, await readMyReportStates(db, this.deviceId), now);
      }

      if (result.conflicts.length > 0) {
        await db.conflicts.bulkAdd(result.conflicts.map((c) => ({ ...c, at: now })));
        const total = await db.conflicts.count();
        if (total > MAX_CONFLICTS) {
          const old = await db.conflicts
            .orderBy('at')
            .limit(total - MAX_CONFLICTS)
            .primaryKeys();
          await db.conflicts.bulkDelete(old);
        }
      }
      if (this.clock) await db.setMeta('hlc', this.clock.current());
      result.added = fresh.length;
    });
    if (result.added > 0) for (const l of this.listeners) l(result, source);
    return result;
  }

  /**
   * Re-sign this phone's volunteer presence with the changes `patch` returns
   * (`null`: nothing worth a new one). The next sync sends it.
   */
  private async updatePresence(
    patch: (previous: VolunteerPresence | undefined) => Partial<VolunteerPresence> | null,
  ): Promise<void> {
    await this.init();
    await this.db.transaction('rw', this.db.meta, async () => {
      const previous = await this.db.getMeta<VolunteerPresence>(META_VOLUNTEER_PRESENCE);
      const changes = patch(previous);
      if (!changes) return;
      const hlc = this.opContext().nextHlc();
      const { sig: _sig, ...fields } = previous ?? { available: false };
      const presence = signVolunteerPresence(
        { ...fields, ...changes, hlc } as Omit<VolunteerPresence, 'sig'>,
        this.requireIdentity(),
      );
      await this.db.setMeta(META_VOLUNTEER_PRESENCE, presence);
      await this.db.setMeta('hlc', hlc);
    });
  }

  /** Join or leave HQ's assignment roster (volunteer mode on/off). */
  async setVolunteerAvailable(available: boolean): Promise<void> {
    // Leaving volunteer mode also stops sharing the position.
    await this.updatePresence((previous) =>
      (previous?.available ?? false) === available
        ? null
        : available
          ? { available }
          : { available, lat: undefined, lon: undefined },
    );
  }

  /** Name or nickname HQ shows next to this volunteer; empty removes it. */
  async setVolunteerName(raw: string): Promise<void> {
    const name = cleanVolunteerName(raw);
    await this.updatePresence((previous) =>
      previous?.name === name ? null : { name, available: previous?.available ?? false },
    );
  }

  /**
   * Share the approximate position (~100 m) while in volunteer mode, so HQ
   * can send the nearest volunteer. Sent again only after moving 200 m or
   * after 5 minutes.
   */
  async updateVolunteerLocation(position: { lat: number; lon: number }): Promise<void> {
    const lat = roundVolunteerCoord(position.lat);
    const lon = roundVolunteerCoord(position.lon);
    await this.updatePresence((previous) => {
      if (!previous?.available) return null;
      const last =
        previous.lat !== undefined && previous.lon !== undefined
          ? { lat: previous.lat, lon: previous.lon, at: parseHlc(previous.hlc).wall }
          : undefined;
      return shouldSendVolunteerLocation(last, { lat, lon }, this.now()) ? { lat, lon } : null;
    });
  }

  /**
   * Demo reset: forget every op, entity and announcement this device holds
   * and start over from the server (the server switched to a new data set).
   * The device identity, its clock and the pinned HQ key stay.
   */
  async resetLocalData(): Promise<void> {
    await this.init();
    const db = this.db;
    await db.transaction('rw', [...db.mergeTables, db.broadcasts], async () => {
      for (const table of [
        db.oplog,
        db.outbox,
        db.records,
        db.reports,
        db.incidents,
        db.tasks,
        db.conflicts,
        db.broadcasts,
      ]) {
        await table.clear();
      }
      await db.resources.clear();
      await db.resources.bulkPut(await db.resourceBases.toArray());
      const stale = (await db.meta.toCollection().primaryKeys()).filter(
        (key) =>
          key.startsWith('sync.') ||
          key.startsWith('report.activity:') ||
          key === META_VOLUNTEER_ACK,
      );
      await db.meta.bulkDelete(stale);
    });
    for (const listener of this.listeners) {
      listener({ added: 0, duplicates: 0, rejected: 0, conflicts: [] }, 'net');
    }
  }

  async hideMyReport(reportId: string): Promise<void> {
    await this.init();
    await hideReport(this.db, this.deviceId, reportId);
  }

  /** Re-materialise entity tables from records (and resource bases). */
  private async projectRecords(rows: readonly RecordRow[]): Promise<void> {
    const db = this.db;
    const resourceIds = rows.filter((r) => r.entity === 'resource').map((r) => r.id);
    const bases = new Map(
      (await db.resourceBases.bulkGet(resourceIds))
        .filter((b): b is Resource => b !== undefined)
        .map((b) => [b.id, b]),
    );
    for (const row of rows) {
      switch (row.entity) {
        case 'resource': {
          const base = bases.get(row.id);
          const value = projectEntity({ ...row, entity: 'resource' }, base);
          await (value
            ? db.resources.put(value)
            : base
              ? db.resources.put(base)
              : db.resources.delete(row.id));
          break;
        }
        case 'report': {
          const value = projectEntity({ ...row, entity: 'report' });
          await (value ? db.reports.put(value) : db.reports.delete(row.id));
          break;
        }
        case 'incident': {
          const value = projectEntity({ ...row, entity: 'incident' });
          await (value ? db.incidents.put(value) : db.incidents.delete(row.id));
          break;
        }
        case 'task': {
          const value = projectEntity({ ...row, entity: 'task' });
          await (value ? db.tasks.put(value) : db.tasks.delete(row.id));
          break;
        }
      }
    }
  }

  /** Sign and apply ops created on this device. */
  private async local(ops: Op[]): Promise<Op[]> {
    const keys = this.requireIdentity();
    const signed = ops.map((op) => signOp(op, keys));
    await this.applyOps(signed, 'local');
    return signed;
  }

  // -------------------------------------------------------------------------
  // Seeding
  // -------------------------------------------------------------------------

  /**
   * Load OSM resources (from `poi.geojson`) as bases. Ops already received
   * for them are re-applied on top. Safe to call on every start.
   */
  async seedResources(resources: readonly Resource[]): Promise<void> {
    await this.init();
    const db = this.db;
    // The same poi.geojson is seeded on every start; skip it when unchanged.
    const fingerprint = seedFingerprint(resources);
    if ((await db.getMeta<string>(META_SEED)) === fingerprint) return;
    await db.transaction('rw', [db.resourceBases, db.resources, db.records, db.meta], async () => {
      await db.resourceBases.bulkPut([...resources]);
      const keys = resources.map((r) => recordKey('resource', r.id));
      const records = await db.records.bulkGet(keys);
      const out: Resource[] = [];
      resources.forEach((base, i) => {
        const record = records[i];
        out.push((record && projectEntity({ ...record, entity: 'resource' }, base)) || base);
      });
      await db.resources.bulkPut(out);
      await db.setMeta(META_SEED, fingerprint);
    });
  }

  // -------------------------------------------------------------------------
  // Actions (UI)
  // -------------------------------------------------------------------------

  /** Create a report (≤ 2 taps flow). Returns the stored report. */
  async submitReport(input: NewReport): Promise<Report> {
    await this.init();
    const ctx = this.opContext();
    const { onSite, photoThumb, ...fields } = input;
    const report: Report = {
      ...fields,
      id: ulid(),
      deviceId: this.deviceId,
      createdHlc: ctx.nextHlc(),
      channel: 'net',
    };
    const ops = [reportOp(ctx, report)];
    // The photo is a separate priority-3 op: the report leaves first, the
    // photo follows on a good connection (PLAN.md F4).
    if (photoThumb) ops.push(reportPhotoOp(ctx, report.id, photoThumb));
    // A report about a resource also updates the resource's status.
    if (input.resourceId && input.resourceStatus) {
      ops.push(
        ...resourceStatusOps(ctx, input.resourceId, input.resourceStatus, this.now(), { onSite }),
      );
    }
    await this.local(ops);
    return report;
  }

  /** "Działa / Kolejka / Pusto" on a resource card; `onSite` for volunteers at the point. */
  async updateResourceStatus(
    resourceId: string,
    status: ResourceStatus,
    options: { onSite?: boolean } = {},
  ): Promise<void> {
    await this.init();
    await this.local(resourceStatusOps(this.opContext(), resourceId, status, this.now(), options));
  }

  /** Shelter occupancy +/- (PN-counter). */
  async changeOccupancy(resourceId: string, delta: number): Promise<void> {
    await this.init();
    await this.local([occupancyOp(this.opContext(), resourceId, delta)]);
  }

  /** Staff: create a task (optionally for an incident or resource). */
  async createTask(input: NewTask): Promise<Task> {
    await this.init();
    const id = ulid();
    const ctx = this.opContext();
    const ops = [putOp(ctx, 'task', id, { ...input, state: 'open' }, 1)];
    await this.local(ops);
    return { id, ...input, state: 'open' };
  }

  /** Volunteer: "I'll take it". */
  async takeTask(taskId: string): Promise<void> {
    await this.init();
    await this.local(taskStateOps(this.opContext(), taskId, 'taken', this.deviceId));
  }

  /** Staff: assign a task to a volunteer's device. */
  async assignTask(taskId: string, assigneeDeviceId: string): Promise<void> {
    await this.init();
    await this.local(taskStateOps(this.opContext(), taskId, 'taken', assigneeDeviceId));
  }

  /** Volunteer: "Done". */
  async completeTask(taskId: string): Promise<void> {
    await this.init();
    await this.local(taskStateOps(this.opContext(), taskId, 'done'));
  }

  /** Staff only: cancel a task (terminal). */
  async cancelTask(taskId: string): Promise<void> {
    await this.init();
    await this.local(taskStateOps(this.opContext(), taskId, 'cancelled'));
  }

  /** Staff: "Confirm" / "False alarm" / "Resolved" on an incident. */
  async decideIncident(incidentId: string, status: IncidentStatus): Promise<void> {
    await this.init();
    await this.local([incidentDecisionOp(this.opContext(), incidentId, status)]);
  }

  /** "Outdated" / "false alarm" from someone on site (PLAN.md F6). Anyone may vote. */
  async voteIncident(incidentId: string, kind: VoteKind): Promise<void> {
    await this.init();
    await this.local([incidentVoteOp(this.opContext(), incidentId, kind)]);
  }

  /** Verification (M3): write an incident computed locally (LWW per field). */
  async putIncident(incident: Incident): Promise<void> {
    await this.init();
    const { manualStatus: _manual, ...auto } = incident;
    await this.local([putOp(this.opContext(), 'incident', incident.id, auto, 2)]);
  }

  // -------------------------------------------------------------------------
  // Channel API (QR / SMS / sound, used by M4)
  // -------------------------------------------------------------------------

  /** Validate and merge ops received over a channel. */
  async importOps(
    input: readonly unknown[],
    channel: Exclude<OpSource, 'local'>,
  ): Promise<ApplyResult> {
    const checked = partitionValidOps(input, { now: this.now() });
    // Staff decisions arriving from another phone (QR, sound) are trusted only
    // when HQ signed them; anything else comes through the server, which
    // checks who is staff (PLAN.md §5.2).
    const hq = await this.getHq();
    const { allowed, rejected } = partitionAuthorizedOps(
      checked.valid,
      (deviceId) => !!hq && deviceId === hq.deviceId,
    );
    const signedByHq = allowed.filter(
      (op) => !isStaffOnlyOp(op) || (hq !== undefined && verifyOp(op, hq.publicKey)),
    );
    const result = await this.applyOps(signedByHq, channel);
    result.rejected +=
      checked.rejected.length + rejected.length + allowed.length - signedByHq.length;
    return result;
  }

  /** HQ key used to verify broadcasts; pinned on first contact. */
  async getHq(): Promise<HqInfo | undefined> {
    await this.init();
    return this.db.getMeta<HqInfo>('hq');
  }

  /** Pin the HQ key. A different key later is ignored (returns false). */
  async pinHq(info: HqInfo): Promise<boolean> {
    const current = await this.getHq();
    if (current) return current.publicKey === info.publicKey;
    await this.db.setMeta('hq', info);
    return true;
  }

  /**
   * Store a staff broadcast after checking its HQ signature. Forged or
   * malformed packets are rejected; duplicates are ignored.
   */
  async importBroadcast(
    input: unknown,
    channel: Channel,
  ): Promise<'added' | 'duplicate' | 'rejected'> {
    const hq = await this.getHq();
    const parsed = broadcastSchema.safeParse(input);
    if (!hq || !parsed.success) return 'rejected';
    const broadcast = parsed.data as Broadcast;
    if (!verifyBroadcast(broadcast, hq.publicKey)) return 'rejected';
    if (await this.db.broadcasts.get(broadcast.id)) return 'duplicate';
    // The full announcement replaces a copy heard earlier over sound.
    await this.db.broadcasts
      .where('seq')
      .equals(broadcast.seq)
      .filter((b) => b.channel === 'sound')
      .delete();
    await this.db.broadcasts.put({ ...broadcast, receivedAt: this.now(), channel });
    return 'added';
  }

  /**
   * "Eter" (PLAN.md F5): an announcement heard through the microphone. Only a
   * packet signed with the pinned HQ key is stored; forged ones are rejected.
   * `no-hq`: this phone has never synced, so it cannot check the signature.
   */
  async importEterPacket(
    packet: Uint8Array,
  ): Promise<{ result: 'added' | 'duplicate' | 'rejected' | 'no-hq'; message?: EterMessage }> {
    const hq = await this.getHq();
    if (!hq) return { result: 'no-hq' };
    const message = decodeEter(packet, hq.publicKey);
    if (!message) return { result: 'rejected' };
    if ((await this.db.broadcasts.where('seq').equals(message.seq).count()) > 0) {
      return { result: 'duplicate', message };
    }
    await this.db.broadcasts.put({
      id: `eter:${message.seq}`,
      seq: message.seq,
      kind: message.kind,
      payload: { message: message.text },
      // The sound packet has its own signature, checked above.
      sig: 'eter',
      receivedAt: this.now(),
      channel: 'sound',
    });
    return { result: 'added', message };
  }

  /** Highest broadcast seq received (for `GET /api/broadcasts?since=`). */
  async lastBroadcastSeq(): Promise<number> {
    await this.init();
    // A copy heard over sound does not count: the server still has to send
    // the full announcement and every earlier one this phone missed.
    const last = await this.db.broadcasts
      .orderBy('seq')
      .reverse()
      .filter((b) => b.channel !== 'sound')
      .first();
    return last?.seq ?? 0;
  }

  /** What this device has: highest HLC per author device. */
  async getPeerVector(): Promise<PeerVector> {
    await this.init();
    return peerVectorOf(await this.db.oplog.toArray());
  }

  /**
   * Ops the peer lacks, in send order (SOS first). Without a vector, the
   * whole outbox is exported (one-way "courier" mode).
   */
  async exportOpsSince(peerVector?: PeerVector): Promise<Op[]> {
    await this.init();
    const db = this.db;
    const rows = peerVector
      ? await db.oplog.toArray()
      : await db.oplog.bulkGet(await db.outbox.toCollection().primaryKeys());
    const ops = rows
      .filter((r): r is NonNullable<typeof r> => r !== undefined)
      .map(({ receivedAt: _r, source: _s, ...op }) => op as Op);
    return opsMissingFor(ops, peerVector ?? {});
  }
}
