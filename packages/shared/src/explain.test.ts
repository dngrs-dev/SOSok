import { describe, expect, it } from 'vitest';
import { explainConflict } from './explain.js';
import { formatHlc } from './hlc.js';
import type { MergeConflict } from './merge.js';

const T = 1_764_940_800_000;
const h = (wall: number, deviceId: string, counter = 0) => formatHlc({ wall, counter, deviceId });

function conflict(rule: MergeConflict['rule'], winner: string, loser: string): MergeConflict {
  return {
    entity: 'resource',
    entityId: 'w1',
    field: 'status',
    rule,
    winner: { value: 'empty', hlc: winner, deviceId: winner.split(':')[2]! },
    loser: { value: 'ok', hlc: loser, deviceId: loser.split(':')[2]! },
  };
}

describe('explainConflict', () => {
  it('explains a newer write', () => {
    expect(explainConflict(conflict('lww', h(T + 4000, 'dev-a'), h(T, 'dev-b')))).toEqual({
      reason: 'newer_write',
      i18nKey: 'conflicts.reason.newer_write',
      deltaMs: 4000,
    });
  });

  it('explains a tie broken by deviceId', () => {
    expect(explainConflict(conflict('lww', h(T, 'dev-b'), h(T, 'dev-a'))).reason).toBe(
      'tie_higher_device',
    );
  });

  it('treats a higher counter at the same ms as newer', () => {
    expect(explainConflict(conflict('lww', h(T, 'dev-a', 2), h(T, 'dev-b', 1)))).toMatchObject({
      reason: 'newer_write',
      deltaMs: 0,
    });
  });

  it('explains immutable reports', () => {
    expect(explainConflict(conflict('append', h(T, 'dev-a'), h(T + 1, 'dev-a'))).reason).toBe(
      'immutable_first_write',
    );
  });
});
