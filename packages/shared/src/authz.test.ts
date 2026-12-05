import { describe, expect, it } from 'vitest';
import { isStaffOnlyOp, partitionAuthorizedOps } from './authz.js';
import { HlcClock } from './hlc.js';
import {
  incidentDecisionOp,
  occupancyOp,
  putOp,
  resourceStatusOps,
  taskStateOps,
  type OpContext,
} from './ops.js';
import type { Op } from './types.js';

const T = 1_764_940_800_000;
function ctx(deviceId: string): OpContext {
  const clock = new HlcClock(deviceId, undefined, () => T);
  let n = 0;
  return { deviceId, nextHlc: () => clock.next(), newId: () => `${deviceId}-${++n}` };
}

describe('isStaffOnlyOp', () => {
  const resident = ctx('resident');
  it('lets anyone report resources, count people, take and finish tasks', () => {
    for (const op of [
      ...resourceStatusOps(resident, 'osm:node/1', 'empty', T),
      occupancyOp(resident, 'osm:node/1', 5),
      ...taskStateOps(resident, 'task-1', 'taken', 'resident'),
      ...taskStateOps(resident, 'task-1', 'done'),
    ]) {
      expect(isStaffOnlyOp(op)).toBe(false);
    }
  });

  it('keeps decisions, task creation and cancelling for staff', () => {
    expect(isStaffOnlyOp(incidentDecisionOp(resident, 'inc-1', 'false_alarm'))).toBe(true);
    expect(isStaffOnlyOp(putOp(resident, 'incident', 'inc-1', { credibility: 1 }))).toBe(true);
    expect(isStaffOnlyOp(putOp(resident, 'task', 't1', { title: 'x', priority: 1 }))).toBe(true);
    expect(isStaffOnlyOp(taskStateOps(resident, 't1', 'cancelled')[0]!)).toBe(true);
  });

  it('lets anyone vote on an incident', () => {
    const vote: Op = {
      ...incidentDecisionOp(resident, 'inc-1', 'confirmed'),
      field: 'votes',
      kind: 'gset',
      value: 'resident:false_alarm',
    };
    expect(isStaffOnlyOp(vote)).toBe(false);
  });
});

describe('partitionAuthorizedOps', () => {
  it('rejects staff-only ops from devices that are not staff', () => {
    const fake = incidentDecisionOp(ctx('resident'), 'inc-1', 'false_alarm');
    const real = incidentDecisionOp(ctx('hq-laptop'), 'inc-1', 'confirmed');
    const report = resourceStatusOps(ctx('resident'), 'osm:node/1', 'ok', T)[0]!;
    const { allowed, rejected } = partitionAuthorizedOps(
      [fake, real, report],
      (id) => id === 'hq-laptop',
    );
    expect(allowed).toEqual([real, report]);
    expect(rejected).toEqual([{ opId: fake.opId, reason: 'staff only' }]);
  });
});
