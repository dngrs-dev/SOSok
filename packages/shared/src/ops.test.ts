import { describe, expect, it } from 'vitest';
import { HlcClock, parseHlc } from './hlc.js';
import { materialize } from './merge.js';
import {
  incidentDecisionOp,
  isVolunteerConfirmation,
  occupancyOp,
  putOp,
  reportOp,
  reportPriority,
  resourceStatusOps,
  taskStateOps,
  type OpContext,
} from './ops.js';
import { projectResource, projectTask } from './project.js';
import type { Report, Resource } from './types.js';
import { validateOp } from './validate.js';

const T = 1_764_940_800_000;

function ctx(deviceId: string): OpContext {
  const clock = new HlcClock(deviceId, undefined, () => T);
  let n = 0;
  return { deviceId, nextHlc: () => clock.next(), newId: () => `${deviceId}-${++n}` };
}

const water: Resource = {
  id: 'osm:node/1',
  type: 'water',
  name: 'Woda',
  lat: 52.2,
  lon: 21,
  status: 'unknown',
  statusConfirmedAt: 0,
  confirmations: [],
  source: 'osm',
};

describe('reportPriority', () => {
  it('puts SOS and life threats first', () => {
    expect(reportPriority({ category: 'sos_medical', severity: 1 })).toBe(0);
    expect(reportPriority({ category: 'fire', severity: 3 })).toBe(0);
    expect(reportPriority({ category: 'fire', severity: 2 })).toBe(1);
    expect(reportPriority({ category: 'no_water', severity: 1 })).toBe(2);
  });
});

describe('op factories', () => {
  it('create valid ops with increasing HLCs and unique ids', () => {
    const c = ctx('dev-a');
    const report: Report = {
      id: 'rep-1',
      deviceId: 'dev-a',
      category: 'sos_trapped',
      severity: 3,
      lat: 52.2,
      lon: 21,
      createdHlc: '001764940800000:00000:dev-a',
      channel: 'net',
    };
    const ops = [
      reportOp(c, report),
      ...resourceStatusOps(c, water.id, 'ok', T),
      occupancyOp(c, water.id, 4),
      putOp(c, 'task', 'task-1', { id: 'ignored', title: 'Help', priority: 5 }),
      ...taskStateOps(c, 'task-1', 'taken', 'dev-a'),
      incidentDecisionOp(c, 'inc-1', 'false_alarm'),
    ];
    for (const o of ops) expect(validateOp(o)).toBeNull();
    expect(ops[0]!.priority).toBe(0);
    expect(new Set(ops.map((o) => o.opId)).size).toBe(ops.length);
    const counters = ops.map((o) => parseHlc(o.hlc).counter);
    expect(counters).toEqual([...counters].sort((a, b) => a - b));
    expect((ops[5]!.value as Record<string, unknown>).id).toBeUndefined();
  });

  it('resource status ops set status, time and confirmations', () => {
    const a = resourceStatusOps(ctx('dev-a'), water.id, 'empty', T + 1000);
    const b = resourceStatusOps(ctx('dev-b'), water.id, 'empty', T + 2000);
    const r = projectResource(materialize([...a, ...b]).get(`resource/${water.id}`)!, water)!;
    expect(r.status).toBe('empty');
    expect(r.confirmations).toEqual(['dev-a', 'dev-b']);
    expect(r.statusConfirmedAt).toBe(T + 2000);
  });

  it('records an on-site volunteer confirmation as a stronger, valid G-set entry', () => {
    const ops = resourceStatusOps(ctx('vol-1'), water.id, 'ok', T, { onSite: true });
    for (const o of ops) expect(validateOp(o)).toBeNull();
    const r = projectResource(materialize(ops).get(`resource/${water.id}`)!, water)!;
    expect(r.confirmations).toEqual(['volunteer:vol-1']);
    expect(isVolunteerConfirmation(r.confirmations[0]!)).toBe(true);
    expect(isVolunteerConfirmation('dev-a')).toBe(false);
  });

  it('two offline volunteers adding +5 occupancy give +10', () => {
    const ops = [occupancyOp(ctx('dev-a'), water.id, 5), occupancyOp(ctx('dev-b'), water.id, 5)];
    const r = projectResource(materialize(ops).get(`resource/${water.id}`)!, {
      ...water,
      occupancy: 0,
    })!;
    expect(r.occupancy).toBe(10);
  });

  it('rejects a zero or fractional occupancy delta', () => {
    expect(() => occupancyOp(ctx('dev-a'), water.id, 0)).toThrow();
    expect(() => occupancyOp(ctx('dev-a'), water.id, 1.5)).toThrow();
  });

  it('task state ops move a task through the lattice', () => {
    const staff = ctx('staff1');
    const vol = ctx('dev-v');
    const ops = [
      putOp(staff, 'task', 't', { title: 'Check well', priority: 2 }),
      ...taskStateOps(vol, 't', 'taken', 'dev-v'),
      ...taskStateOps(vol, 't', 'done'),
    ];
    const t = projectTask(materialize(ops).get('task/t')!)!;
    expect(t).toMatchObject({ state: 'done', assigneeDeviceId: 'dev-v' });
  });
});
