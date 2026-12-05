/**
 * Deterministic merge of operations into entity records (PLAN.md §5.2).
 *
 * Every rule is a join-semilattice, so applying the same set of ops in any
 * order, any number of times, yields the same record (commutative,
 * associative, idempotent). The same code runs on phones and on the server.
 *
 * | kind      | rule                                                         |
 * |-----------|--------------------------------------------------------------|
 * | `lww`     | per-field last-writer-wins by HLC (tie → higher deviceId)    |
 * | `counter` | PN-counter: sum of deltas, each op counted once (by opId)    |
 * | `gset`    | grow-only set union                                          |
 * | `state`   | task lattice open < taken < done, `cancelled` terminal       |
 * | `append`  | immutable entity; first write (lowest HLC, opId) is kept     |
 */
import { compareHlc } from './hlc.js';
import type { EntityKind, MergeKind, Op, TaskState } from './types.js';

export interface LwwField {
  k: 'lww';
  v: unknown;
  hlc: string;
  deviceId: string;
}
export interface CounterField {
  k: 'counter';
  /** opId → delta. Keyed by opId so replays are not counted twice. */
  deltas: Record<string, number>;
}
export interface GSetField {
  k: 'gset';
  /** Sorted, unique. */
  items: string[];
}
export interface StateField {
  k: 'state';
  v: TaskState;
}
export type FieldState = LwwField | CounterField | GSetField | StateField;

export interface AppendValue {
  v: unknown;
  hlc: string;
  opId: string;
}

export interface EntityRecord {
  entity: EntityKind;
  id: string;
  fields: Record<string, FieldState>;
  /** Immutable value for append-only entities (reports). */
  appended?: AppendValue;
  /** Highest HLC of any op applied to this record. */
  updatedHlc: string;
}

/** Rank of task states in the lattice. `cancelled` is terminal. */
export const TASK_STATE_RANK: Record<TaskState, number> = {
  open: 0,
  taken: 1,
  done: 2,
  cancelled: 3,
};

/** Prefix of per-status confirmation sets on resources (`confirmations.ok`). */
export const CONFIRMATIONS_PREFIX = 'confirmations.';

/** The only mutable field of a report: its photo, sent separately at priority 3. */
export const REPORT_PHOTO_FIELD = 'photoThumb';

/**
 * Merge rule of every known field. Ops whose kind does not match the
 * registered rule are ignored, so a buggy or malicious client cannot break
 * convergence. Unknown fields default to LWW.
 */
export const FIELD_KINDS: Record<EntityKind, Record<string, Exclude<MergeKind, 'append'>>> = {
  resource: {
    type: 'lww',
    name: 'lww',
    lat: 'lww',
    lon: 'lww',
    status: 'lww',
    statusConfirmedAt: 'lww',
    confirmations: 'gset',
    occupancy: 'counter',
    capacity: 'lww',
    source: 'lww',
  },
  task: {
    incidentId: 'lww',
    resourceId: 'lww',
    title: 'lww',
    assigneeDeviceId: 'lww',
    state: 'state',
    priority: 'lww',
  },
  incident: {
    category: 'lww',
    reportIds: 'lww',
    lat: 'lww',
    lon: 'lww',
    credibility: 'lww',
    status: 'lww',
    manualStatus: 'lww',
    votes: 'gset',
    priority: 'lww',
    firstSeen: 'lww',
    lastSeen: 'lww',
  },
  // The report itself is append-only; its photo travels as a separate,
  // low-priority op (PLAN.md F4: photos only on a good connection).
  report: { photoThumb: 'lww' },
};

/** Registered merge rule of a field (LWW when unknown). */
export function fieldKind(entity: EntityKind, field: string): Exclude<MergeKind, 'append'> {
  if (entity === 'resource' && field.startsWith(CONFIRMATIONS_PREFIX)) return 'gset';
  return FIELD_KINDS[entity][field] ?? 'lww';
}

/** Fields that ops may never touch. */
const FORBIDDEN_FIELDS = new Set(['id', '__proto__', 'constructor', 'prototype']);

/** Why an op did or did not change a record; used by the conflicts screen. */
export interface MergeConflict {
  entity: EntityKind;
  entityId: string;
  field: string;
  rule: 'lww' | 'append';
  winner: { value: unknown; hlc: string; deviceId: string };
  loser: { value: unknown; hlc: string; deviceId: string };
}

export interface MergeResult {
  record: EntityRecord;
  /** False when the op was a replay or lost to existing data. */
  changed: boolean;
  /**
   * Set when two devices wrote different values to the same LWW field and
   * one of them lost.
   */
  conflicts: MergeConflict[];
}

export function emptyRecord(entity: EntityKind, id: string): EntityRecord {
  return { entity, id, fields: {}, updatedHlc: '' };
}

/** Stable key for a record (`resource/osm:node/1`). */
export function recordKey(entity: EntityKind, id: string): string {
  return `${entity}/${id}`;
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  return JSON.stringify(a) === JSON.stringify(b);
}

function mergeLww(
  record: EntityRecord,
  fields: Record<string, FieldState>,
  field: string,
  op: Op,
  value: unknown,
  conflicts: MergeConflict[],
): boolean {
  const current = fields[field];
  const incoming: LwwField = { k: 'lww', v: value, hlc: op.hlc, deviceId: op.deviceId };
  if (!current || current.k !== 'lww') {
    fields[field] = incoming;
    return true;
  }
  const cmp = compareHlc(op.hlc, current.hlc);
  if (cmp === 0) return false; // replay
  const [winner, loser] = cmp > 0 ? [incoming, current] : [current, incoming];
  if (winner.deviceId !== loser.deviceId && !sameValue(winner.v, loser.v)) {
    conflicts.push({
      entity: record.entity,
      entityId: record.id,
      field,
      rule: 'lww',
      winner: { value: winner.v, hlc: winner.hlc, deviceId: winner.deviceId },
      loser: { value: loser.v, hlc: loser.hlc, deviceId: loser.deviceId },
    });
  }
  if (cmp > 0) {
    fields[field] = incoming;
    return true;
  }
  return false;
}

function mergeCounter(
  fields: Record<string, FieldState>,
  field: string,
  opId: string,
  delta: unknown,
): boolean {
  if (typeof delta !== 'number' || !Number.isFinite(delta)) return false;
  const current = fields[field];
  const deltas = current?.k === 'counter' ? current.deltas : {};
  if (opId in deltas) return false;
  fields[field] = { k: 'counter', deltas: { ...deltas, [opId]: delta } };
  return true;
}

function mergeGSet(fields: Record<string, FieldState>, field: string, value: unknown): boolean {
  const add = (Array.isArray(value) ? value : [value]).filter(
    (x): x is string => typeof x === 'string',
  );
  if (add.length === 0) return false;
  const current = fields[field];
  const set = new Set(current?.k === 'gset' ? current.items : []);
  const before = set.size;
  for (const x of add) set.add(x);
  if (set.size === before && current?.k === 'gset') return false;
  fields[field] = { k: 'gset', items: [...set].sort() };
  return true;
}

function mergeState(fields: Record<string, FieldState>, field: string, value: unknown): boolean {
  if (typeof value !== 'string' || !Object.hasOwn(TASK_STATE_RANK, value)) return false;
  const next = value as TaskState;
  const current = fields[field];
  if (current?.k === 'state' && TASK_STATE_RANK[current.v] >= TASK_STATE_RANK[next]) return false;
  fields[field] = { k: 'state', v: next };
  return true;
}

function mergeField(
  record: EntityRecord,
  fields: Record<string, FieldState>,
  field: string,
  kind: MergeKind,
  op: Op,
  value: unknown,
  conflicts: MergeConflict[],
): boolean {
  if (FORBIDDEN_FIELDS.has(field) || value === undefined) return false;
  if (kind !== fieldKind(record.entity, field)) return false;
  switch (kind) {
    case 'lww':
      return mergeLww(record, fields, field, op, value, conflicts);
    case 'counter':
      return mergeCounter(fields, field, op.opId, value);
    case 'gset':
      return mergeGSet(fields, field, value);
    case 'state':
      return mergeState(fields, field, value);
    default:
      return false;
  }
}

function mergeAppend(record: EntityRecord, op: Op, conflicts: MergeConflict[]): AppendValue | null {
  const incoming: AppendValue = { v: op.value, hlc: op.hlc, opId: op.opId };
  const current = record.appended;
  if (!current) return incoming;
  if (current.opId === op.opId) return null;
  const cmp = compareHlc(op.hlc, current.hlc) || (op.opId < current.opId ? -1 : 1);
  const [winner, loser] = cmp < 0 ? [incoming, current] : [current, incoming];
  if (!sameValue(winner.v, loser.v)) {
    conflicts.push({
      entity: record.entity,
      entityId: record.id,
      field: '*',
      rule: 'append',
      winner: { value: winner.v, hlc: winner.hlc, deviceId: deviceOf(winner.hlc) },
      loser: { value: loser.v, hlc: loser.hlc, deviceId: deviceOf(loser.hlc) },
    });
  }
  return cmp < 0 ? incoming : null;
}

function deviceOf(hlc: string): string {
  return hlc.slice(hlc.indexOf(':', hlc.indexOf(':') + 1) + 1);
}

/**
 * Apply one op to a record and report what happened. Pure: never mutates
 * `record`. Ops for another entity/id, or with an unusable shape, are
 * ignored (`changed: false`); validate ops with `validateOp` before storing.
 */
export function mergeOp(record: EntityRecord | undefined, op: Op): MergeResult {
  const base = record ?? emptyRecord(op.entity, op.entityId);
  const conflicts: MergeConflict[] = [];
  if (base.entity !== op.entity || base.id !== op.entityId) {
    return { record: base, changed: false, conflicts };
  }

  const fields = { ...base.fields };
  let appended = base.appended;
  let changed = false;

  if (op.entity === 'report' || op.kind === 'append') {
    // Reports are append-only: only `append` ops on reports are meaningful.
    if (op.entity === 'report' && op.kind === 'append') {
      const next = mergeAppend(base, op, conflicts);
      if (next) {
        appended = next;
        changed = true;
      }
    } else if (op.entity === 'report' && op.field === REPORT_PHOTO_FIELD && op.kind === 'lww') {
      // The one mutable part of a report: its photo, sent separately.
      changed = mergeField(base, fields, op.field, op.kind, op, op.value, conflicts);
    }
  } else if (op.field === undefined) {
    // Whole-entity put: every key is merged with its registered rule at the
    // op's HLC (so a task created as `taken` still goes through the lattice).
    if (op.kind === 'lww' && op.value && typeof op.value === 'object' && !Array.isArray(op.value)) {
      for (const [key, value] of Object.entries(op.value as Record<string, unknown>)) {
        const kind = fieldKind(base.entity, key);
        if (mergeField(base, fields, key, kind, op, value, conflicts)) changed = true;
      }
    }
  } else {
    changed = mergeField(base, fields, op.field, op.kind, op, op.value, conflicts);
  }

  const updatedHlc =
    !base.updatedHlc || compareHlc(op.hlc, base.updatedHlc) > 0 ? op.hlc : base.updatedHlc;
  const next: EntityRecord = { entity: base.entity, id: base.id, fields, updatedHlc };
  if (appended) next.appended = appended;
  return { record: next, changed, conflicts };
}

/** Apply one op to a record. Pure, commutative and idempotent. */
export function applyOp(record: EntityRecord | undefined, op: Op): EntityRecord {
  return mergeOp(record, op).record;
}

/** Build records from scratch out of any set of ops (in any order). */
export function materialize(ops: Iterable<Op>): Map<string, EntityRecord> {
  const records = new Map<string, EntityRecord>();
  for (const op of ops) {
    const key = recordKey(op.entity, op.entityId);
    records.set(key, applyOp(records.get(key), op));
  }
  return records;
}

/** Value of a counter field (sum of all deltas). */
export function counterValue(field: FieldState | undefined): number {
  if (!field || field.k !== 'counter') return 0;
  let sum = 0;
  for (const d of Object.values(field.deltas)) sum += d;
  return sum;
}

/** Plain values of all fields (LWW value, counter sum, set items, state). */
export function fieldValues(record: EntityRecord): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [name, f] of Object.entries(record.fields)) {
    switch (f.k) {
      case 'lww':
        out[name] = f.v;
        break;
      case 'counter':
        out[name] = counterValue(f);
        break;
      case 'gset':
        out[name] = f.items;
        break;
      case 'state':
        out[name] = f.v;
        break;
    }
  }
  return out;
}
