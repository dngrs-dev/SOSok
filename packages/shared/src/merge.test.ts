import { describe, expect, it } from 'vitest';
import { formatHlc } from './hlc.js';
import { applyOp, materialize, mergeOp, recordKey, type EntityRecord } from './merge.js';
import { projectIncident, projectReport, projectResource, projectTask } from './project.js';
import type { Op, Report, Resource } from './types.js';

const T = 1_764_940_800_000;
let seq = 0;

function op(
  partial: Partial<Op> & Pick<Op, 'entity' | 'entityId' | 'kind' | 'value'>,
  at: {
    wall?: number;
    counter?: number;
    deviceId?: string;
  } = {},
): Op {
  const deviceId = at.deviceId ?? partial.deviceId ?? 'dev-a';
  seq += 1;
  return {
    opId: `op-${String(seq).padStart(6, '0')}`,
    hlc: formatHlc({ wall: at.wall ?? T, counter: at.counter ?? 0, deviceId }),
    deviceId,
    priority: 2,
    ...partial,
  };
}

/** Deterministic PRNG (mulberry32) for reproducible shuffles. */
function rng(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: T[], seed: number): T[] {
  const r = rng(seed);
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

function snapshot(records: Map<string, EntityRecord>) {
  return Object.fromEntries([...records.entries()].sort(([a], [b]) => (a < b ? -1 : 1)));
}

const water: Resource = {
  id: 'osm:node/1',
  type: 'water',
  name: 'Studnia oligoceńska',
  lat: 52.2,
  lon: 21.0,
  status: 'unknown',
  statusConfirmedAt: 0,
  confirmations: [],
  source: 'osm',
};

const report: Report = {
  id: 'rep-1',
  deviceId: 'dev-a',
  category: 'no_water',
  severity: 2,
  lat: 52.2,
  lon: 21.0,
  createdHlc: formatHlc({ wall: T, counter: 0, deviceId: 'dev-a' }),
  channel: 'net',
};

/** A mixed workload touching every merge rule from several devices. */
function workload(): Op[] {
  const res = { entity: 'resource' as const, entityId: water.id };
  const task = { entity: 'task' as const, entityId: 'task-1' };
  return [
    op({ ...res, field: 'status', kind: 'lww', value: 'ok' }, { wall: T + 10, deviceId: 'dev-a' }),
    op(
      { ...res, field: 'status', kind: 'lww', value: 'empty' },
      { wall: T + 20, deviceId: 'dev-b' },
    ),
    op(
      { ...res, field: 'status', kind: 'lww', value: 'queue' },
      { wall: T + 20, deviceId: 'dev-c' },
    ),
    op({ ...res, field: 'occupancy', kind: 'counter', value: 5 }, { deviceId: 'dev-a' }),
    op({ ...res, field: 'occupancy', kind: 'counter', value: 5 }, { deviceId: 'dev-b' }),
    op({ ...res, field: 'occupancy', kind: 'counter', value: -2 }, { deviceId: 'dev-c' }),
    op({ ...res, field: 'confirmations.ok', kind: 'gset', value: 'dev-a' }, { deviceId: 'dev-a' }),
    op({ ...res, field: 'confirmations.queue', kind: 'gset', value: ['dev-c', 'dev-d'] }),
    op({ ...task, kind: 'lww', value: { title: 'Bring water', priority: 3, state: 'open' } }),
    op(
      { ...task, field: 'state', kind: 'state', value: 'taken' },
      { wall: T + 5, deviceId: 'dev-b' },
    ),
    op(
      { ...task, field: 'state', kind: 'state', value: 'done' },
      { wall: T + 6, deviceId: 'dev-b' },
    ),
    op(
      { ...task, field: 'state', kind: 'state', value: 'taken' },
      { wall: T + 9, deviceId: 'dev-c' },
    ),
    op(
      { ...task, field: 'assigneeDeviceId', kind: 'lww', value: 'dev-b' },
      { wall: T + 5, deviceId: 'dev-b' },
    ),
    op(
      { ...task, field: 'assigneeDeviceId', kind: 'lww', value: 'dev-c' },
      { wall: T + 9, deviceId: 'dev-c' },
    ),
    op({ entity: 'report', entityId: report.id, kind: 'append', value: report }),
    op(
      {
        entity: 'report',
        entityId: report.id,
        kind: 'append',
        value: { ...report, channel: 'sms' },
      },
      { wall: T + 100, deviceId: 'dev-a' },
    ),
  ];
}

describe('materialize', () => {
  it('is commutative: any order of ops gives the same state', () => {
    const ops = workload();
    const expected = snapshot(materialize(ops));
    for (let seed = 1; seed <= 50; seed++) {
      expect(snapshot(materialize(shuffle(ops, seed)))).toEqual(expected);
    }
  });

  it('is idempotent: replaying ops (duplicates from several channels) changes nothing', () => {
    const ops = workload();
    const expected = snapshot(materialize(ops));
    const replayed = shuffle([...ops, ...ops, ...ops.slice(0, 5)], 7);
    expect(snapshot(materialize(replayed))).toEqual(expected);
  });

  it('is associative: merging partial states equals merging everything at once', () => {
    const ops = workload();
    const half = Math.floor(ops.length / 2);
    const left = materialize(ops.slice(0, half));
    // Continue from a partial state with the remaining ops.
    for (const o of ops.slice(half)) {
      const key = recordKey(o.entity, o.entityId);
      left.set(key, applyOp(left.get(key), o));
    }
    expect(snapshot(left)).toEqual(snapshot(materialize(ops)));
  });
});

describe('merge rules', () => {
  const records = () => materialize(workload());

  it('LWW: later HLC wins, ties on wall/counter go to the higher deviceId', () => {
    const r = projectResource(records().get(recordKey('resource', water.id))!, water)!;
    expect(r.status).toBe('queue'); // dev-c > dev-b at the same wall time
  });

  it('PN-counter: two offline +5 give +10, not +5', () => {
    const r = projectResource(records().get(recordKey('resource', water.id))!, water)!;
    expect(r.occupancy).toBe(8); // +5 +5 -2
  });

  it('PN-counter adds to the base value', () => {
    const rec = applyOp(
      undefined,
      op({ entity: 'resource', entityId: water.id, field: 'occupancy', kind: 'counter', value: 3 }),
    );
    expect(projectResource(rec, { ...water, occupancy: 10 })!.occupancy).toBe(13);
  });

  it('G-set: confirmations count only for the current status', () => {
    const r = projectResource(records().get(recordKey('resource', water.id))!, water)!;
    expect(r.confirmations).toEqual(['dev-c', 'dev-d']);
  });

  it('task lattice: a stale "taken" cannot revive a done task', () => {
    const t = projectTask(records().get(recordKey('task', 'task-1'))!)!;
    expect(t.state).toBe('done');
    expect(t.title).toBe('Bring water');
    expect(t.assigneeDeviceId).toBe('dev-c');
  });

  it('task lattice: cancelled is terminal', () => {
    const ops = [
      op({ entity: 'task', entityId: 't', kind: 'lww', value: { title: 'x', priority: 1 } }),
      op({ entity: 'task', entityId: 't', field: 'state', kind: 'state', value: 'cancelled' }),
      op(
        { entity: 'task', entityId: 't', field: 'state', kind: 'state', value: 'done' },
        { wall: T + 99 },
      ),
    ];
    for (const order of [ops, [...ops].reverse()]) {
      expect(projectTask(materialize(order).get('task/t')!)!.state).toBe('cancelled');
    }
  });

  it('append: a report is immutable, the first write is kept', () => {
    const rep = projectReport(records().get(recordKey('report', report.id))!)!;
    expect(rep.channel).toBe('net');
  });

  it('append: lww/field ops on reports are ignored', () => {
    const base = applyOp(
      undefined,
      op({ entity: 'report', entityId: report.id, kind: 'append', value: report }),
    );
    const res = mergeOp(
      base,
      op({ entity: 'report', entityId: report.id, field: 'text', kind: 'lww', value: 'edit' }),
    );
    expect(res.changed).toBe(false);
    expect(projectReport(res.record)!.text).toBeUndefined();
  });

  it('manual staff decision overrides automatic scoring', () => {
    const id = 'inc-1';
    const ops = [
      op(
        {
          entity: 'incident',
          entityId: id,
          kind: 'lww',
          value: {
            category: 'fire',
            reportIds: ['r1'],
            lat: 52,
            lon: 21,
            credibility: 0.2,
            status: 'unverified',
            priority: 1,
            firstSeen: T,
            lastSeen: T,
          },
        },
        { deviceId: 'server' },
      ),
      op(
        {
          entity: 'incident',
          entityId: id,
          field: 'manualStatus',
          kind: 'lww',
          value: 'confirmed',
        },
        { deviceId: 'staff1' },
      ),
      // Later automatic rescoring must not undo the human decision.
      op(
        { entity: 'incident', entityId: id, field: 'status', kind: 'lww', value: 'false_alarm' },
        { wall: T + 50, deviceId: 'server' },
      ),
    ];
    const inc = projectIncident(materialize(ops).get('incident/inc-1')!)!;
    expect(inc.status).toBe('confirmed');
    expect(inc.manualStatus).toBe('confirmed');
  });

  it('whole-entity put routes keys through their registered rules', () => {
    const rec = materialize([
      op({ entity: 'task', entityId: 't2', field: 'state', kind: 'state', value: 'done' }),
      op(
        {
          entity: 'task',
          entityId: 't2',
          kind: 'lww',
          value: { title: 'x', priority: 1, state: 'open' },
        },
        { wall: T + 10 },
      ),
    ]).get('task/t2')!;
    expect(projectTask(rec)!.state).toBe('done');
  });

  it('ignores ops whose kind does not match the field rule', () => {
    const rec = applyOp(
      undefined,
      op({ entity: 'resource', entityId: 'x', field: 'occupancy', kind: 'counter', value: 2 }),
    );
    const res = mergeOp(
      rec,
      op({ entity: 'resource', entityId: 'x', field: 'occupancy', kind: 'lww', value: 100 }),
    );
    expect(res.changed).toBe(false);
  });

  it('never lets ops overwrite the id or the prototype', () => {
    const rec = applyOp(
      undefined,
      op({
        entity: 'task',
        entityId: 't3',
        kind: 'lww',
        value: JSON.parse('{"id":"evil","__proto__":{"x":1},"title":"ok","priority":1}'),
      }),
    );
    expect(Object.keys(rec.fields).sort()).toEqual(['priority', 'title']);
    expect(projectTask(rec)!.id).toBe('t3');
  });

  it('ignores ops addressed to another record', () => {
    const rec = applyOp(
      undefined,
      op({ entity: 'task', entityId: 'a', kind: 'lww', value: { title: 'a' } }),
    );
    expect(
      mergeOp(rec, op({ entity: 'task', entityId: 'b', kind: 'lww', value: { title: 'b' } }))
        .changed,
    ).toBe(false);
  });
});

describe('mergeOp conflicts', () => {
  it('reports both versions when two devices wrote different values', () => {
    const a = op(
      { entity: 'resource', entityId: water.id, field: 'status', kind: 'lww', value: 'ok' },
      { wall: T + 1, deviceId: 'dev-a' },
    );
    const b = op(
      { entity: 'resource', entityId: water.id, field: 'status', kind: 'lww', value: 'empty' },
      { wall: T + 2, deviceId: 'dev-b' },
    );
    // Arrival order b then a: a loses.
    const res = mergeOp(applyOp(undefined, b), a);
    expect(res.changed).toBe(false);
    expect(res.conflicts).toHaveLength(1);
    expect(res.conflicts[0]).toMatchObject({
      field: 'status',
      rule: 'lww',
      winner: { value: 'empty', deviceId: 'dev-b' },
      loser: { value: 'ok', deviceId: 'dev-a' },
    });
    // Arrival order a then b: b wins, same conflict reported.
    const res2 = mergeOp(applyOp(undefined, a), b);
    expect(res2.changed).toBe(true);
    expect(res2.conflicts[0]).toEqual(res.conflicts[0]);
  });

  it('does not report a conflict for a replay or the same value', () => {
    const a = op(
      { entity: 'resource', entityId: water.id, field: 'status', kind: 'lww', value: 'ok' },
      { deviceId: 'dev-a' },
    );
    const b = op(
      { entity: 'resource', entityId: water.id, field: 'status', kind: 'lww', value: 'ok' },
      { wall: T + 1, deviceId: 'dev-b' },
    );
    const rec = applyOp(undefined, a);
    expect(mergeOp(rec, a)).toMatchObject({ changed: false, conflicts: [] });
    expect(mergeOp(rec, b).conflicts).toEqual([]);
  });
});
