/**
 * Local database (IndexedDB via Dexie): the on-device source of truth.
 *
 * - `oplog`: every op this device knows (own and received), unique by opId.
 * - `outbox`: ops not yet acknowledged by the server, sent by priority.
 * - `records`: merge state per entity (see `@sosok/shared` merge.ts).
 * - `resources`, `reports`, `incidents`, `tasks`: materialised entities the
 *   UI reads. Never write to them directly: go through `DataCore`.
 * - `resourceBases`: OSM resources from `poi.geojson`, ops are layered on top.
 * - `conflicts`: recent LWW conflicts, for the conflicts demo screen.
 * - `broadcasts`: verified staff announcements (HTTP or sound channel).
 * - `meta`: device identity, HLC, sync cursor, pinned HQ key.
 */
import Dexie, { type EntityTable } from 'dexie';
import type {
  Broadcast,
  Channel,
  EntityRecord,
  Incident,
  MergeConflict,
  Op,
  Report,
  Resource,
  Task,
} from '@sosok/shared';

/** Where an op came from. `local` = created on this device. */
export type OpSource = 'local' | Channel;

export interface OplogRow extends Op {
  receivedAt: number;
  source: OpSource;
}

export interface OutboxRow {
  opId: string;
  priority: number;
  hlc: string;
  attempts: number;
}

export interface RecordRow extends EntityRecord {
  /** `${entity}/${id}` */
  key: string;
}

export interface ConflictRow extends MergeConflict {
  id?: number;
  at: number;
}

export interface MetaRow {
  key: string;
  value: unknown;
}

export interface BroadcastRow extends Broadcast {
  receivedAt: number;
  channel: Channel;
}

export class SosokDB extends Dexie {
  resources!: EntityTable<Resource, 'id'>;
  resourceBases!: EntityTable<Resource, 'id'>;
  reports!: EntityTable<Report, 'id'>;
  incidents!: EntityTable<Incident, 'id'>;
  tasks!: EntityTable<Task, 'id'>;
  records!: EntityTable<RecordRow, 'key'>;
  oplog!: EntityTable<OplogRow, 'opId'>;
  outbox!: EntityTable<OutboxRow, 'opId'>;
  conflicts!: EntityTable<ConflictRow, 'id'>;
  meta!: EntityTable<MetaRow, 'key'>;
  broadcasts!: EntityTable<BroadcastRow, 'id'>;

  constructor(name = 'sosok') {
    super(name);
    this.version(1).stores({
      resources: 'id, type, status',
      resourceBases: 'id',
      reports: 'id, deviceId, category, createdHlc',
      incidents: 'id, status, priority, category',
      tasks: 'id, state, assigneeDeviceId, incidentId, priority',
      records: 'key, entity',
      oplog: 'opId, hlc, [deviceId+hlc], source',
      outbox: 'opId, [priority+hlc]',
      conflicts: '++id, at',
      meta: 'key',
    });
    this.version(2).stores({
      broadcasts: 'id, seq, receivedAt',
    });
  }

  /** All tables the merge pipeline writes to (for transactions). */
  get mergeTables() {
    return [
      this.oplog,
      this.outbox,
      this.records,
      this.resources,
      this.resourceBases,
      this.reports,
      this.incidents,
      this.tasks,
      this.conflicts,
      this.meta,
    ];
  }

  async getMeta<T>(key: string): Promise<T | undefined> {
    return (await this.meta.get(key))?.value as T | undefined;
  }

  async setMeta(key: string, value: unknown): Promise<void> {
    await this.meta.put({ key, value });
  }
}
